// Public entry point for `src/core` — the isomorphic (browser + Node) surface that the
// hookup Phase 2 `ui-browser` console panel consumes as `sc-console/core` (see
// ui-console/package.json `exports` and ui-browser's Stream A). This barrel is the ONE
// documented contract between the two sibling packages: everything Phase 2/3 depends on is
// re-exported here, and nothing under `src/tui/**` (Node-only terminal frontend) or any
// `*.test.ts` is. Keep it curated and additive — Stream B imports wire/model types straight
// from here.
//
// `verbatimModuleSyntax` is on, so value re-exports use `export { … }` and type-only
// re-exports use `export type { … }` / `export type *`. Relative specifiers keep the
// NodeNext `.js` extension so the built `dist/core/index.js` resolves its siblings.

// -- Transport --------------------------------------------------------------------------------
export { ServerClient } from './transport/http.js'
export type { ServerClientOptions, EventStreamHandle } from './transport/http.js'
export {
  TransportError,
  ServerUnreachableError,
  AuthError,
  ForbiddenError,
  BadRequestError,
  ApiVersionError,
  RejectionError,
  HttpStatusError,
} from './transport/errors.js'

// -- SSE --------------------------------------------------------------------------------------
export { EventStream } from './sse/stream.js'
export type { StreamState, EventStreamOptions } from './sse/stream.js'
export { SseParser } from './sse/parser.js'
export type { SseFrame } from './sse/parser.js'

// -- Session ----------------------------------------------------------------------------------
export { GameSession } from './session/session.js'
export type {
  SubmitResult,
  ServerClientLike,
  EventStreamLike,
  StreamFactoryOptions,
  GameSessionOptions,
  SessionCallbacks,
} from './session/session.js'
export { EventLog } from './session/eventLog.js'
export type { LoggedEvent } from './session/eventLog.js'

// -- Catalog ----------------------------------------------------------------------------------
export { CatalogIndex } from './catalogIndex.js'
export type { SearchHit } from './catalogIndex.js'

// -- Commands: catalog-of-commands, menu tree, serialization, labels, composer ----------------
export { COMMAND_SPECS, ALL_COMMAND_TYPES } from './commands/catalogOfCommands.js'
// The payment SHAPE helpers (`commands/payment.ts`) — separate from `paymentEditor.ts`'s
// payment SEMANTICS below. Exported because `ui-browser` composes and reads payments too, and
// must not hand-roll `payment.workers`: see `model/commands.ts`'s `PaymentWire` for the engine
// wire break that makes a hand-rolled read silently report every cost as zero.
export { EMPTY_PAYMENT, paymentOf, resourceTokensOf, workerAssignmentsOf } from './commands/payment.js'
export type { EditableAspect, FieldSpec, CommandSpec } from './commands/catalogOfCommands.js'
export { buildMenuTree } from './commands/grouping.js'
export type { MenuNode } from './commands/grouping.js'
export { toWireJson, wireForDisplay, commandFromWire } from './commands/serialize.js'
export { labelCommand, labelFieldValue, describeResolution, labelEventCardForViewer } from './commands/labels.js'
export type { LabelCtx } from './commands/labels.js'
export { suggestionsFor, parseScalar, subFieldsOf } from './commands/composer.js'
export type { Suggestion, ComposerCtx, SubField } from './commands/composer.js'

// -- Editors: payment / card-set / retreat / starting-forces (all pure) -----------------------
export {
  optionLine,
  buildPaymentOptions,
  classifyPayment,
  createPaymentState,
  inc,
  dec,
  reset,
  clearAll,
  toWire,
  tallyLine,
  buildCostOf,
  costHintLine,
  grantedPurchaseDiscount,
  technologyCostFor,
  playerTechnologyDeck,
  resourceTypeOf,
  paymentTotals,
  discountPayment,
  workerAvailabilityLine,
} from './commands/paymentEditor.js'
export type {
  PaymentOption,
  PaymentOutcome,
  PaymentState,
  BuildCommand,
  GrantedDiscount,
  PurchaseTarget,
} from './commands/paymentEditor.js'
export {
  cardSetChoices,
  recoverableCardChoices,
  retreatUnitChoices,
  withRetreatUnits,
  startingForcesRows,
  startingUnitRoster,
  withAreaAssignment,
  withPayment,
  withCards,
  withResolution,
  undepleteResourceCardChoices,
  undepleteCap,
  withUndepleteCards,
  unitListChoices,
  unitListVerb,
  withUnits,
} from './commands/setEditors.js'
export type {
  CardChoice,
  UnitChoice,
  StartingForcesRow,
  ResourceCardChoice,
  UnitListCommand,
} from './commands/setEditors.js'

// -- Editor: Event-card resolutions (M11.3-M11.6, pure) ---------------------------------------
export {
  RESOLUTION_LIST_CAP,
  capNoticeLine,
  freeNoticeLine,
  purchaseCostHint,
  needsResolution,
  needsResolutionEditor,
  resolutionModelsFor,
  resolutionNoun,
  cardsGroupKey,
  candidateResolutionsFor,
  executedCardOf,
  executesAnotherCard,
  nextResolutionStep,
  pruneUnreachedResolutions,
  resolvedCardsOf,
  selectionFrom,
  seedSelection,
  toResolution,
} from './commands/resolutionEditor.js'
export type {
  AreaChoice,
  EventCardChoice,
  ResolutionBearingCommand,
  OptionList,
  ResolutionCtx,
  ResolutionModel,
  ResolutionSelection,
  ResolutionStepInfo,
  ResourceAreaChoice,
  RouteChoice,
  RouteEndChoice,
  TechChoice,
  TransportChoice,
  UnitGiftChoice,
  UnitRowChoice,
  UpgradeChoice,
} from './commands/resolutionEditor.js'

// -- Screens (each returns string[]) ----------------------------------------------------------
export { planetName, buildPlanetBlock, buildBoard } from './format/board.js'
export { buildHand } from './format/hand.js'
export { buildPlayer } from './format/player.js'
export { buildPlanetDetail } from './format/planet.js'
export { buildBattle, labelAbilityPause } from './format/battle.js'
export { buildSetup } from './format/setup.js'
// New in iteration 5 (doc 04 §4.4/§4.5) — the `research`/`eventcards` screens. The
// `ui-browser` panel's `ScreenKey` (doc 05, a later stream) dispatches to these two directly.
export { buildResearch } from './format/research.js'
export { buildEventCards } from './format/eventcards.js'
// `legalcmd` — the currently legal commands, grouped/capped. Unlike the two above, its legal
// array does not live on `PlayerView`: `buildLegalCommands(legal, view, catalog)` takes it as
// its own first argument (see format/legalcmd.ts's header comment for why).
export { buildLegalCommands } from './format/legalcmd.js'

// -- Formatters (status line, events, rejections) ---------------------------------------------
export { formatStatusLine, subFrameLabel } from './format/status.js'
export type { StatusExtra } from './format/status.js'
export { lossReason } from './format/lossReason.js'
export { EVENT_FORMATTERS, missingEventFormatters, formatEvent } from './format/event.js'
// FmtCtx is DECLARED in format/event.ts (rejection.ts only re-exports it) — export it from the
// one declaring module to avoid a duplicate-symbol conflict.
export type { FmtCtx } from './format/event.js'
export { REJECTION_MESSAGES, rejectionMessageKeyDiff, formatRejection } from './format/rejection.js'
// The one place a typed `EventCardEffect` becomes a sentence (doc 04 §5) — shared by the
// `eventcards` screen above and doc 03's resolution editor (a sibling stream).
export { describeEffect } from './format/eventCardEffect.js'
// The victory explanation `GameOverFrame.resolution` / `Event.GameEnded.resolution` now carry
// (engine `0e05081`) — one renderer, used by the status line, the do-menu and the event feed.
export { labelVictory, victoryKindOf, victoryExplanation, tiebreakSuffix } from './format/victory.js'

// -- Id/label + view-index + table helpers ----------------------------------------------------
export {
  labelUnit,
  labelOrder,
  labelBase,
  labelTransport,
  labelEndpoint,
  labelRoute,
  labelResourceCard,
  labelCard,
  labelEventCard,
  labelCost,
  describeBattleWideBonus,
  // The Brood War ids (`INST-BW-*`, `DEF-BW-040`, `LEAD-BW-010`) — same contract as the eleven
  // above, exported for the same reason: `idLabels` is the ONE place an id becomes prose, and a
  // panel that hand-rolls `#${id.index}` drifts from the terminal client's wording.
  labelInstallation,
  labelGuardToken,
  labelLeadershipCard,
} from './format/idLabels.js'
export { indexView } from './format/viewIndex.js'
export type { ViewIndex } from './format/viewIndex.js'
export { alignColumns } from './format/table.js'

// -- Model: view / commands / events / rejections / wire / ids / enums / catalog --------------
// Pure-type modules re-export all their types via `export type *`; the few value exports
// (functions/consts) are named explicitly.
export { topFrame, findFrame, unitArea, VICTORY_RESOLUTION_KIND } from './model/view.js'
export type * from './model/view.js'
export {
  actsForOvermind,
  pieceSets,
  SCENARIOS,
  scenarioFactions,
  scenarioOf,
  scenarioSideOf,
  teammateOf,
  UNPLAYED_OVERMIND,
} from './model/scenarios.js'
export type * from './model/scenarios.js'
// `workersOnly`/`NO_PAYMENT` build the Brood War `Payment` object (engine BW2) — the only
// breaking inbound wire change, so every payment-composing call site goes through one of them.
export { workersOnly, NO_PAYMENT } from './model/commands.js'
export type * from './model/commands.js'
export { EVENT_KINDS } from './model/events.js'
export type * from './model/events.js'
export { REJECTION_KINDS } from './model/rejections.js'
export type * from './model/rejections.js'
export { API_VERSION } from './model/wire.js'
export type * from './model/wire.js'
export { idKey, asMap, entryPairs, mapGet } from './model/ids.js'
export type * from './model/ids.js'
export { FACTION_RACE } from './model/enums.js'
export type * from './model/enums.js'
export { EVENT_CARD_EFFECT_KINDS, LEADERSHIP_CARD_EFFECT_KINDS } from './model/catalog.js'
export type * from './model/catalog.js'
