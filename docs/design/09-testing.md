# 9. Testing

`npm test` → vitest, **336 tests across 19 files**, all colocated `*.test.ts`, no network, no
running server required (fakes injected everywhere). `npm run build` (tsc strict) and
`npm run lint` (oxlint) complete the green-bar definition, mirroring ui-browser's.

## Suite inventory

| File | Tests | Proves |
|---|---|---|
| `core/sse/parser.test.ts` | 15 | frame splits across chunk boundaries (mid-line, mid-UTF-8), multi-`data:`, CRLF/CR, comments, `bootstrap-required` frames, garbage resilience |
| `core/sse/stream.test.ts` | 6 | in-order delivery, seq dedup, reconnect resends `Last-Event-ID`, injected-sleep backoff sequence, bootstrap-required stops (no auto-reconnect), stop() aborts, auth ⇒ terminal |
| `core/transport/http.test.ts` | 23 | per-endpoint headers (Bearer / X-Admin-Token / Last-Event-ID / Accept), apiVersion enforcement, every status → its typed error, 422 → `RejectionError` carrying the parsed rejection, network failure → `ServerUnreachableError` |
| `core/session/session.test.ts` | 7 | token→seat resolution, auto-bootstrap, view-cache staleness, POST/SSE dedup by seq, seat-switch stream reset + log isolation, hotseat auto-switch, rejection-as-value |
| `core/catalogIndex.test.ts` | 7 | iteration-5 accessors: `moduleSpaceLimit`, `technologyOutcome`, `techNamesInDeck` (dedup by tech name, first-seen order, skips non-technology/unknown ids), `eventCardDef`/`buildingDef` aliases |
| `core/commands/catalogOfCommands.test.ts` | 17 | exactly the 65-command roster (base game + M9's combat-ability commands + iteration 5's M10.2–M10.5/M11.1–M11.6 catch-up); groupBy ⊆ fields; structural spot-checks (incl. `PlaceOrder.special`, `PurchaseBuildingOrModule.useSpecialDiscount`, `BuildUnit`'s trailing `destroys`/`useSpecialDiscount`) |
| `core/commands/serialize.test.ts` | 81 | golden equality with the server api-reference example payloads (incl. `UseStartOfBattleAbility`'s payment map + `UseConsume`'s optional field); property: every one of the 65 specs emits exactly `['@type','player',...fields]`; required-field throw |
| `core/commands/grouping.test.ts` | 7 | drill-down shape, single-value level skipping, single-type root skip, empty input |
| `core/commands/labels.test.ts` | 3 | `RevealOrder` naming the resolved planet from `orderStacks`, never leaking the face-down type/special, bare `(#N)` fallback (no catalog, no `orderStacks`, unresolvable index) |
| `core/commands/paymentEditor.test.ts` | 24 | option building (incl. permanents), canonical seeding, clamping, zero-dropping `toWire`, tally math, `buildCostOf` per command kind (incl. race-lookup-via-view and undefined-not-a-false-cost fallbacks), `workerAvailabilityLine` |
| `core/format/event.test.ts` | 25 | formatter exists for all 115 kinds, unknown-kind fallback, own-vs-other redaction branches, exact strings (incl. M9 combat-ability events; iteration 5's 32 new kinds have honest placeholder formatters pending docs 02–04) |
| `core/format/rejection.test.ts` | 15 | message table ⟷ `REJECTION_KINDS` both directions (all 118), 3-line shape, wording spot-checks |
| `core/format/screens.test.ts` | 23 | every screen against the two hand-written fixture views (mid-game, battle), incl. the reshaped `BattleFrame` (`SkirmishResolution` pending + `triggeredSplash`) |
| `core/model/view.test.ts` | 13 | round-trip of every reshaped/new state shape: `BattleFrame.pending` (`SkirmishResolution`/`Retreat`), `triggeredSplash`, `battleWideDetector`, `Skirmish.splashTriggeredBy`, `MobilizeFrame.recallUsed`, and (iteration 5) `BattleFrame`'s `battleWideBonus`/`mustPlayCardsFirstFaceUp`/`pendingAdaptiveDraw` |
| `core/model/wireManifest.test.ts` | 6 | the cross-repo drift alarm (ch. 8); skips loudly without the sibling checkout |
| `core/isomorphic.test.ts` | 37 | no `node:*`/builtin/`process` usage anywhere in core |
| `tui/match.test.ts` | 9 | REPL prefix/nearest-match resolution |
| `tui/context.test.ts` | 5 | REPL context construction |
| `core/format/table.test.ts` | 5 | column alignment |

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

## Gaps / future work

- No automated full-game integration test yet (the plan's optional `test:live`); the engine's
  own `legalCommands` property tests make a scripted self-play loop feasible — worth adding
  once combat-phase editors get real-game exercise.
- TUI interaction flows (menus/editors) rely on the thin-glue argument + live use; a
  scripted-PTY smoke test would harden them if they grow logic.
