# 9. Testing

`npm test` → vitest, **545 tests across 23 files** (measured as of Iteration 5; it was 336
tests/19 files before that iteration's M10.2–M11.6 wire catch-up, event-card resolution editor,
and live-defect fixes), all colocated `*.test.ts`, no network, no running server required (fakes
injected everywhere). `npm run build` (tsc strict) and `npm run lint` (oxlint) complete the
green-bar definition, mirroring ui-browser's.

## Suite inventory

| File | Tests | Proves |
|---|---|---|
| `core/sse/parser.test.ts` | 15 | frame splits across chunk boundaries (mid-line, mid-UTF-8), multi-`data:`, CRLF/CR, comments, `bootstrap-required` frames, garbage resilience |
| `core/sse/stream.test.ts` | 7 | in-order delivery, seq dedup, reconnect resends `Last-Event-ID`, injected-sleep backoff sequence, bootstrap-required stops (no auto-reconnect), stop() aborts, auth ⇒ terminal |
| `core/transport/http.test.ts` | 24 | per-endpoint headers (Bearer / X-Admin-Token / Last-Event-ID / Accept), apiVersion enforcement, every status → its typed error, 422 → `RejectionError` carrying the parsed rejection, network failure → `ServerUnreachableError` |
| `core/session/session.test.ts` | 13 | token→seat resolution, auto-bootstrap, view-cache staleness, POST/SSE dedup by seq, seat-switch stream reset + log isolation, hotseat auto-switch, rejection-as-value |
| `core/catalogIndex.test.ts` | 7 | iteration-5 accessors: `moduleSpaceLimit`, `technologyOutcome`, `techNamesInDeck` (dedup by tech name, first-seen order, skips non-technology/unknown ids), `eventCardDef`/`buildingDef` aliases |
| `core/commands/catalogOfCommands.test.ts` | 30 | exactly the 66-command roster (base game + M9's combat-ability commands + iteration 5's M10.2–M10.5/M11.1–M11.6 catch-up + `ResolveDrawnEventCard`, rulesEngine cf028d6); groupBy ⊆ fields; structural spot-checks (incl. `PlaceOrder.special`, `PurchaseBuildingOrModule.useSpecialDiscount`, `BuildUnit`'s trailing `destroys`/`useSpecialDiscount`) |
| `core/commands/composer.test.ts` | 5 | `suggestionsFor`'s iteration-5 field-name special cases (`techName` from the viewer's own `technologyDeck`, no redaction leak; `choice` annotating `ChooseSpecialResearchCapability`'s precondition) alongside the plain-enum path |
| `core/commands/grouping.test.ts` | 20 | drill-down shape, single-value level skipping, single-type root skip, empty input, the hoisted-single-candidate leaf (M9 catch-up), and the `PlayEventCard` list-valued group key + nested-sealed-union collapse (doc 03) |
| `core/commands/labels.test.ts` | 29 | `RevealOrder` naming the planet directly (engine `bf6039b`, 07-live-defects.md §B2), bare-id fallback with no catalog, never naming a type/special the command doesn't carry, plus the Research/special-order and Retreat-destination-planet label cases (07-live-defects.md §B3) |
| `core/commands/paymentEditor.test.ts` | 30 | option building (incl. permanents), canonical seeding, clamping, zero-dropping `toWire`, tally math, `buildCostOf` per command kind (incl. race-lookup-via-view and undefined-not-a-false-cost fallbacks), `workerAvailabilityLine` |
| `core/commands/resolutionEditor.test.ts` | 40 | `resolutionModelsFor`/`toResolution`/`selectionFrom` round-trips for all 12 model kinds covering the 13 `EventCardResolution` wire variants, the zero-component `GainConquestPointChoice`, the 200-item cap + notice line, and the two OR-branch designs each returning two models |
| `core/commands/serialize.test.ts` | 85 | golden equality with the server api-reference example payloads (incl. `UseStartOfBattleAbility`'s payment map + `UseConsume`'s optional field); property: every one of the 65 specs emits exactly `['@type','player',...fields]`; required-field throw |
| `core/commands/setEditors.test.ts` | 9 | card-set/unit-list/starting-forces editors, plus `UseSpecializedStrategy`'s `recoverableCardChoices` (discard pile then draw pile, source-labeled rows) and `withResolution`'s present-but-`[]`-not-missing contract |
| `core/format/eventCardEffect.test.ts` | 29 | `describeEffect`'s pure switch over the `EventCardEffect` kinds, one sentence per kind, raw-`kind`-plus-known-field fallback for the rest |
| `core/format/event.test.ts` | 37 | formatter exists for all 115 kinds, unknown-kind fallback, own-vs-other redaction branches, exact strings (incl. M9 combat-ability events and iteration 5's 32 new/3 revised kinds) |
| `core/format/rejection.test.ts` | 39 | message table ⟷ `REJECTION_KINDS` both directions (all 118), 3-line shape, wording spot-checks |
| `core/format/screens.test.ts` | 47 | every screen against the four hand-written fixture views (mid-game, battle, and iteration 5's Regrouping-Step-8 + `ResearchFrame` fixtures), incl. the reshaped `BattleFrame` (`SkirmishResolution` pending + `triggeredSplash`) and the new `research.ts`/`eventcards.ts` screens |
| `core/format/table.test.ts` | 5 | column alignment |
| `core/isomorphic.test.ts` | 41 | no `node:*`/builtin/`process` usage anywhere in core |
| `core/model/view.test.ts` | 13 | round-trip of every reshaped/new state shape: `BattleFrame.pending` (`SkirmishResolution`/`Retreat`), `triggeredSplash`, `battleWideDetector`, `Skirmish.splashTriggeredBy`, `MobilizeFrame.recallUsed`, and (iteration 5) `BattleFrame`'s `battleWideBonus`/`mustPlayCardsFirstFaceUp`/`pendingAdaptiveDraw` |
| `core/model/wireManifest.test.ts` | 6 | the cross-repo drift alarm (ch. 8); skips loudly without the sibling checkout |
| `tui/context.test.ts` | 5 | REPL context construction |
| `tui/match.test.ts` | 9 | REPL prefix/nearest-match resolution |

The TUI proper is deliberately thin glue over tested core modules and is exercised by the live
verification below rather than by TTY-simulation tests.

## Live verification (performed against a running server)

Beyond the unit suite, the shipped binary was verified against the real server on
`localhost:7070`:

- read endpoints, human + `--json`, exit codes `0/1/2/3`;
- a scripted `legal --json | pick first | send -` loop drove the **entire Setup phase** —
  faction choices, both planet-placement rounds with attachments, base decisions, a z-axis
  route (including the opponent's forced bounce), starting forces, deck split, starting
  hands — into Round 1 Planning with an order placed;
- per-seat redaction visible in the narration (`you drew your starting hand: #85 …` vs
  `player2 drew their starting hand`);
- a provoked `WrongSetupStep` rejection rendering the 3-line block with `rule: SET_BG_020`
  (exit 2) and a provoked `403` impersonation guard;
- SSE backfill replay from seq 0 via `events --follow --from 0`;
- the board/status screens rendering the real four-planet galaxy (areas, unit groups, bases,
  claimed resource cards, normal + z-axis routes, transports, face-down order stacks).

**Iteration 5's own live verification** (against a server pinned to engine `bf6039b`, driven from
`ui-browser`'s side but exercising this package's `core` directly — `ui-browser/docs/agents/tasks/
iteration5/live-verification.md`) additionally drove a real two-seat game from Setup through
`GAME_OVER`, confirming `PassResearchStep`, a `PlayEventCard` carrying a `GainUnitsChoice`
resolution (the exact path the `IdCodec` PVector/PSet fix exists for), and the planet-scoped
`RevealOrder` all round-trip for real, not just against fixtures.

## Gaps / future work

- No automated full-game integration test yet (the plan's optional `test:live`); the engine's
  own `legalCommands` property tests make a scripted self-play loop feasible — worth adding
  once combat-phase editors get real-game exercise.
- TUI interaction flows (menus/editors) rely on the thin-glue argument + live use; a
  scripted-PTY smoke test would harden them if they grow logic.
