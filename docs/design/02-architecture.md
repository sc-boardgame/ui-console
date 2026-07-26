# 2. Architecture & module map

## The one hard constraint: an isomorphic core

```
┌────────────────────────────────────────────────────────────┐
│  src/tui/           Node-only terminal frontend            │
│  readline REPL, @inquirer prompts, ANSI, argv/env/config,  │
│  one-shot CLI, play loop, admin flows                      │
└──────────────▲─────────────────────────────────────────────┘
               │ plain TS interfaces (GameSession, screens → string[])
┌──────────────┴─────────────────────────────────────────────┐
│  src/core/          ISOMORPHIC (browser + Node)            │
│  model/  transport/  sse/  session/  format/  commands/    │
│  catalogIndex — WHATWG fetch/streams only, no ANSI         │
└────────────────────────────────────────────────────────────┘
```

Nothing under `src/core/` imports `node:*`, references `process`, or emits ANSI escapes; it
uses only `fetch`, `ReadableStream`, `AbortController`, `TextDecoder`, `setTimeout` — all
available in Node ≥ 22 *and* browsers. **Enforced**, not aspirational:
`src/core/isomorphic.test.ts` scans every core source for node builtins/`process` usage.
Formatters and screens return plain strings/`string[]`; the frontend decides color. This is
what makes hookup Phase 2 ("the browser console is a visualization of this app") a frontend
swap.

Dependency direction: `tui → core`, never the reverse. Inside core:
`session → transport, sse, model, catalogIndex`; `format`/`commands` → `model, catalogIndex`;
`transport`/`sse`/`model` depend on nothing above them.

## Phase 2 landed: `core` is now a consumable library (`./core`)

The hookup plan's Phase 2 (embedding this console in `ui-browser` as a visualization) has been
built, and it consumes `src/core/` for real — the "frontend swap" the isomorphic split was
designed for. To make that a proper package boundary rather than a reach into sibling source,
this package was library-ified (no `core` logic changed):

- **`src/core/index.ts`** — a public barrel re-exporting the surface Phase 2 depends on
  (`GameSession`, `ServerClient`/`ServerClientLike`, the `build*`/`format*` screens & formatters,
  `buildMenuTree`, `toWireJson`, `labelCommand`/`labelFieldValue`, the payment/set/starting-forces
  editors, `CatalogIndex`, and the model/wire types). This is the one documented import surface;
  add to it (never bypass it) when Phase 2/3 needs another symbol.
- **`package.json` `exports: { "./core": … }`** maps `sc-console/core` → built `dist/core/index.js`
  + `dist/core/index.d.ts`, and **`tsconfig.build.json` now emits declarations** (`declaration` +
  `declarationMap`). `ui-browser` depends on this package (`file:../ui-console`) and consumes the
  **built output + `.d.ts`**, so it never recompiles core's NodeNext-style source under its own
  bundler-mode config. The emitted `.d.ts` is isomorphic-clean (no `NodeJS.*` leak — verified).
- `ui-browser` inherits the drift-alarm protection (ch. 8) automatically by consuming `core`; it
  does **not** add a second wire mirror. See `ui-browser/docs/design/` for the browser side.

## Phase 3 landed: the browser MAP also consumes `core`

`ui-browser`'s hookup Phase 3 ("hookup existing UI elements" — its own
`docs/agents/tasks/hookup1-plan/hookup1-phase3/`) extended Phase 2's frontend swap from the console
panel to the map/HUD: a pure projection layer under `ui-browser/src/live/projection/` turns this
package's wire `PlayerView`/`CatalogIndex` into the exact shapes the map's pre-existing render tree
already consumes, and a gesture→command bridge (`ui-browser/src/live/commandBridge.ts`) submits real
wire `Command`s picked off the same `GameSession.legalCommands()`/`submit()` the console panel uses,
sharing **one** session between both `ui-browser` surfaces. This is a second consumer of `core`, not
a second *kind* of consumption: it still reaches everything **exclusively through the `./core`
barrel** (`GameSession`, `CatalogIndex`, `idKey`, `topFrame`, `FACTION_RACE`, `COMMAND_SPECS`,
`formatRejection`, `labelCommand`, and the model/wire types were all already exported for Phase 2) —
**no barrel additions were needed** for Phase 3 (verified: no commit touches `src/core/index.ts`
after the Phase-2 merge). One planned addition — a `core`-exported helper for resolving which planet
a face-down `RevealOrder` sits on — was instead reimplemented locally in `ui-browser`'s bridge
against the same fixtures `labels.ts` uses, rather than grown into the barrel, so this package's
public surface is unchanged by Phase 3. The drift alarm (ch. 8) still protects both consumers
automatically, with no further action needed here. See `ui-browser/docs/design/ui-design/
12-live-map.md` for the full as-built detail on the browser side.

**Historical note, now resolved:** the "resolving which planet a face-down `RevealOrder` sits on"
constraint above described a genuine engine contract limitation — `RevealOrder` named the order by
`OrderId`, which bakes in the order's type, and a face-down order's type is hidden from every
viewer including its own owner (`PLAN-BG-060`), so no client (this package or `ui-browser`'s
bridge) could ever construct that join. Engine commit `bf6039b` (this iteration's follow-up,
07-live-defects.md §B2) removed it: `RevealOrder` now names only the (public) `planet`, and the
engine resolves the top-of-stack order itself. `labels.ts`'s `RevealOrder` case and
`catalogOfCommands.ts`'s spec (`groupBy: ['planet']`) were updated accordingly in this package;
whatever local reimplementation `ui-browser`'s bridge grew against the old contract is now
unnecessary — that repo's own follow-up, not tracked here.

## Module map (every file, one line each)

```
src/
  main.ts                     entry: argv → one-shot dispatch, or REPL startup
  core/
    index.ts                public barrel — the ./core library entry point (Phase 2)
    model/
      enums.ts                every wire enum (Phase, SetupStep, BattleStep, Faction, …)
      ids.ts                  id wire shapes + idKey/asMap/mapGet ({key,value}[] map decoding)
      commands.ts             the 65-variant Command union, field-for-field, wire form
      rejections.ts           Rejection (open type) + REJECTION_KINDS roster (118)
      events.ts               RedactedEvent (open type) + EVENT_KINDS roster (115)
      view.ts                 PlayerView/GameState/frames/entities + topFrame/findFrame
      catalog.ts              /api/catalog JSON types (plain "kind" tags, id-merged maps)
      wire.ts                 response envelopes, SSE envelope, bootstrap shapes, API_VERSION
      wireManifest.test.ts    the cross-repo drift alarm (ch. 8)
    transport/
      errors.ts               TransportError + typed subclasses (Auth/Forbidden/Rejection/…)
      http.ts                 ServerClient — one method per endpoint + openEventStream
    sse/
      parser.ts               pure incremental SSE frame parser (chunk-boundary safe)
      stream.ts               EventStream — connect/reconnect/backoff/resume state machine
    session/
      eventLog.ts             per-seat ring buffer, seq-watermark dedup
      session.ts              GameSession — seats, active stream, view cache, hotseat
    catalogIndex.ts           indexed catalog lookups + names + fuzzy search (never throws)
    format/
      idLabels.ts             ids → prose (labelUnit/labelOrder/labelRoute/labelResourceCard…)
      event.ts                EVENT_FORMATTERS (all 115 kinds) + formatEvent fallback
      rejection.ts            REJECTION_MESSAGES (all 118 kinds) + 3-line formatRejection
      viewIndex.ts            derived indexes over a PlayerView (units by area, routes, …)
      status/board/planet/player/hand/battle/setup.ts   screens → string[]
      table.ts                column aligner
      fixtures.ts             hand-written sample views (mid-game + battle) for tests
    commands/
      catalogOfCommands.ts    COMMAND_SPECS: per-command fields/kinds/groupBy/editable meta
      labels.ts               labelCommand / labelFieldValue (menu row text)
      grouping.ts             buildMenuTree — the lazy drill-down tree
      serialize.ts            toWireJson (strict exact-field emission) + commandFromWire
      paymentEditor.ts        pure payment-map editing state (+ buildPaymentOptions)
      setEditors.ts           card-set / retreat-unit / starting-forces editors (pure)
      composer.ts             suggestionsFor/parseScalar/subFieldsOf (manual builder support)
    isomorphic.test.ts        the no-Node-in-core guard
  tui/
    args.ts                   argv parsing (flags, one-shot subcommands)
    config.ts                 sc-console.json / ~/.config/sc-console (0600)
    ansi.ts                   the ONLY ANSI producer; stable per-player palette
    printer.ts                async print discipline (queue during prompts, line redraw)
    prompts.ts                @inquirer wrappers with CANCEL sentinel + printer suspension
    repl.ts                   the interactive loop + dispatch table + error matrix
    doMenu.ts                 legal-commands drill-down + context banner
    composeFlow.ts            confirm/submit path, manual composer, raw send
    editors.ts                interactive drivers over commands/{paymentEditor,setEditors}
    playLoop.ts               guided mode (FR-5.7)
    adminCli.ts               bootstrap/snapshot flows + hot-replace warning
    oneShot.ts                non-interactive subcommands, exit codes 0/1/2/3
    screens.ts                session → core screen glue, --raw everywhere
    help.ts  context.ts  logger.ts  match.ts   help texts, shared ctx, JSONL log, prefix match
```

## State ownership

The server is authoritative for all game state. `GameSession` (ch. 4) holds the only client
state: the seat/token registry, a cached `{seq, view}` with a staleness flag, per-seat event
ring buffers, and the live stream handle. `tui` holds nothing but prompt-local state. There is
deliberately **no client-side event folding** — see ch. 4 for the rationale.

## Deviations from the plan

- `seatRegistry.ts` was folded into `session.ts` (token→seat resolution is four lines).
- The plan's `src/tui/screens` naming differs slightly (`editors.ts` hosts the interactive
  editor drivers; `context.ts`/`logger.ts`/`match.ts` were extracted for focus).
- REPL `events --follow` shows the recent tail instead of opening a second SSE stream — live
  events already narrate inline, and a second stream per seat would double-deliver. One-shot
  `events --follow` opens a real stream as planned.
