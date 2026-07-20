# `ui-console` — Implementation Plan (Hookup Phase 1)

> **STATUS: IMPLEMENTED.** Milestones C0–C6 shipped (plus the ch. 8 drift alarm, added after
> planning); C7's docs live in [`../../design/`](../../design/README.md), which — together
> with the code — supersedes this plan where they disagree (deviations are listed per design
> chapter). Verified live: full Setup phase driven through the console into Round 1 Planning,
> 232 tests green. Remaining acceptance items (a full multi-round game with combat through the
> interactive menus, §18.3) are exercised-by-construction but not yet walked end-to-end by a
> human.

> **Task source:** `../../../../ui-browser/docs/agents/tasks/hookup1-plan/prompt.md` — this plan
> covers **Phase 1** only: *"Build a completely separate Console Application … that can interact
> with the server & theoretically fully play a game — basically a much more user friendly curl
> wrapper. … The console should be userfriendly enough to prompt options for commands and the
> different subtasks that the player may need to execute."*
>
> **This document is a plan.** No code exists yet in this repo (fresh `git init`, no commits,
> remote `git@github.com:sc-boardgame/ui-console.git`). Every module, function, screen, and
> milestone below is a specification for implementation agents, not a description of built code.

---

## 0. Contents

1. [What we are building & why it's shaped this way](#1-what-we-are-building--why-its-shaped-this-way)
2. [Required reading & load-bearing wire facts](#2-required-reading--load-bearing-wire-facts)
3. [Functional requirements — everything the console must do](#3-functional-requirements--everything-the-console-must-do)
4. [Architecture: two layers, one hard constraint](#4-architecture-two-layers-one-hard-constraint)
5. [Module map with responsibilities & key signatures](#5-module-map-with-responsibilities--key-signatures)
6. [Typing strategy for the wire data](#6-typing-strategy-for-the-wire-data)
7. [The command flow in detail (menus, composer, editors)](#7-the-command-flow-in-detail-menus-composer-editors)
8. [Rendering spec — every screen/view](#8-rendering-spec--every-screenview)
9. [Event & rejection formatting spec](#9-event--rejection-formatting-spec)
10. [SSE, reconnect & state-sync spec](#10-sse-reconnect--state-sync-spec)
11. [Seats, hotseat mode & admin](#11-seats-hotseat-mode--admin)
12. [REPL command reference (the UX contract)](#12-repl-command-reference-the-ux-contract)
13. [One-shot (non-interactive) CLI mode](#13-one-shot-non-interactive-cli-mode)
14. [Error handling matrix](#14-error-handling-matrix)
15. [Toolchain, repo scaffold & conventions](#15-toolchain-repo-scaffold--conventions)
16. [Testing plan](#16-testing-plan)
17. [Milestones C0–C7 with definitions of done](#17-milestones-c0c7-with-definitions-of-done)
18. [Acceptance criteria for Phase 1](#18-acceptance-criteria-for-phase-1)
19. [Non-goals, risks & open questions](#19-non-goals-risks--open-questions)

---

## 1. What we are building & why it's shaped this way

A **terminal application** (Node.js + TypeScript) that connects to the running single-game server
(`server/`, Javalin on port 7070) and lets a human play *StarCraft: The Board Game* end to end —
Setup through Planning/Execution/Combat/Regrouping to Game Over — without ever hand-writing JSON.
It is the "user-friendly curl wrapper": everything the server exposes over HTTP/SSE becomes a
menu, a prompt, or a readable line of text.

Three product ideas drive the whole design:

1. **The server already tells us what's legal.** `GET /api/legal-commands` returns fully-formed,
   ready-to-POST command objects. The console's primary interaction is therefore *"fetch legal
   commands → group them into a drill-down menu → user picks one → POST it verbatim"*. We never
   re-implement game rules client-side. The console adds: human-readable labels, hierarchical
   grouping (so 60 legal `PlaceOrder` variants don't render as 60 flat menu rows), and editors for
   the few fields the server deliberately does *not* enumerate (payment maps, card sets, unit
   lists — see §7.4).
2. **Per-seat redaction is real.** Two seats legitimately see different projections of the same
   game. The console holds one *active seat* at a time; switching seats re-bootstraps view + event
   stream under the new token (§11).
3. **Phase 2 will visualize this app inside `ui-browser`.** The hookup prompt's Phase 2 embeds a
   console *"supposed to be a VISUALIZATION of the separate ui-console/ application"*. Therefore
   the console is split into an **isomorphic core** (`src/core/` — transport, session, formatting,
   command logic; no Node-only APIs, no terminal I/O) and a **terminal frontend** (`src/tui/`).
   Phase 2 reuses `core/` in the browser wholesale and only replaces `tui/`. This constraint is
   non-negotiable and enforced by lint/test (§4, §15).

---

## 2. Required reading & load-bearing wire facts

Implementation agents must read, in this order:

| Doc | Why |
|---|---|
| `server/docs/api-reference.md` | The exact transport contract: endpoints, SSE frames, auth, JSON encoding rules. The console is a client of *this* document. |
| `rulesEngine/docs/api-reference.md` | The data carried over that transport: all 40 `Command` variants (§3), all `Rejection` variants (§4), all `Event`/`RedactedEvent` kinds (§5–6), `PlayerView` (§7), `GameState` shape (§8), `Catalog` (§9). |
| `server/docs/quickstart.md` | The full curl-driven game loop the console automates. |
| `server/docs/design/05-observe-and-reconnect.md` | SSE resume semantics in depth. |
| `ui-browser/docs/agents/tasks/hookup1-plan/prompt.md` | The three-phase goal; Phase 2/3 constraints that shape §4. |

Facts the whole design leans on (copied here so no agent guesses them wrong; the api-reference
files win on any conflict):

- **Base URL** default `http://localhost:7070`. Every JSON response carries `"apiVersion": 1`.
- **Auth:** `Authorization: Bearer <seatToken>` on all `/api/*` calls except the public four
  (`/api/status`, `/api/catalog`, `/api/meta`, `/api/health`). Admin calls (`POST
  /admin/bootstrap`, `POST /admin/snapshot`) use `X-Admin-Token: <adminToken>` instead. Tokens are
  printed to server stdout at startup and returned by `/admin/bootstrap`.
- **The seat is always the token** — never a query param or body field. A command whose `player`
  ≠ the token's seat → `403`.
- **Endpoints:** `POST /api/commands` (one command; `200` → `{apiVersion, events:[{seq, event}]}`,
  `422` → `{apiVersion, rejection}`); `GET /api/view` → `{apiVersion, seq, view}` (seq read
  atomically with the view — the exact SSE resume point); `GET /api/events` → SSE; `GET
  /api/legal-commands` → `{apiVersion, commands:[…]}`; `GET /api/status` →
  `{apiVersion, round, phase, currentPlayer}` with `phase ∈ {SETUP, PLANNING, EXECUTION,
  REGROUPING, GAME_OVER}`, `currentPlayer` a leader string or `null`; `GET /api/catalog` (engine
  `CatalogExporter` JSON, `schemaVersion` 16, uses plain `"kind"` tags); `GET /api/meta`;
  `GET /api/health`.
- **SSE frames:** `id: <seq>` + `data: {"apiVersion":1,"seq":<seq>,"event":{"@kind":…}}`.
  Reconnect with `Last-Event-ID: <lastSeen>` → gap-free, duplicate-free backfill. If too far
  behind (retention window, default 10 000), the server sends `event: bootstrap-required` /
  `data: {"apiVersion":1,"watermark":<seq>}` and closes → client must re-fetch `/api/view` and
  resume from **that response's `seq`** (not the control frame's watermark). On
  backpressure/overflow the server closes the connection — reconnect and resume.
- **JSON discriminators:** inbound commands are tagged `"@type": "<Variant>"`; outbound events /
  rejections / nested sealed unions (`Upgrade`, `ResourceCardId`) are tagged `"@kind"`. The
  catalog alone uses plain `"kind"`.
- **Inbound decoding is strict:** a missing field, an *extra* field, wrong scalar type, or unknown
  `@type` → `400`. The composer must emit *exactly* the declared fields, nothing else.
- **Value encodings:** single-scalar ids are bare scalars (`"raynor"`, `47`); composite ids are
  objects (`OrderId` = `{owner, type, special, index}`, `UnitId` = `{type, index}`,
  `RouteEndpoint` = `{planet, side}`); sealed ids get `@kind`
  (`{"@kind":"AreaResourceCardId","planet":"char","areaIndex":0}`); enums are `name()` strings;
  `Optional` is value-or-`null` (never omitted); `Map` is an array of `{key, value}` entries.
- **`legal-commands` semantics:** every offered command is accepted; every acceptable command is
  offered — **except** it does not enumerate the combinatorial payment space for construction
  commands (one canonical payment per candidate) and similar client-filled degrees of freedom.
  Empty list ⇒ this seat has nothing to do right now.
- **Known server limitation:** after a `POST /admin/bootstrap` hot-replace, `/api/view` and
  `/api/events` keep observing the startup game until process restart. The console must warn about
  this after an in-session bootstrap (§11.3, §14). Also: `/api/catalog` currently serves the M1
  stub fixture content (real shape, stub data) — name lookups must fall back gracefully (§9.4).

---

## 3. Functional requirements — everything the console must do

Numbered so milestones and tests can reference them. **FR-x.y** = requirement.

### FR-1 Connection & configuration
- **FR-1.1** Accept base URL, seat token(s), and admin token via (highest wins): CLI flags →
  environment variables (`SC_BASE`, `SC_SEAT_TOKENS`, `SC_ADMIN_TOKEN`) → config file → interactive
  prompt at startup for whatever is still missing.
- **FR-1.2** Config file: `sc-console.json` in CWD, then `~/.config/sc-console/config.json`.
  Shape: `{ baseUrl, seats: [{player, token}], adminToken? }`. A `connect save` REPL command
  persists the current session's connection info. Document that tokens are secrets; file is
  written `0600`.
- **FR-1.3** On startup: `GET /api/health` (fail fast, clear message if server unreachable), then
  `GET /api/meta`, `GET /api/status`, `GET /api/catalog` (cached for the session), then — if a
  seat token is present — resolve which seat each token belongs to (§11.1) and bootstrap the
  active seat (view + SSE).
- **FR-1.4** Startable with **zero tokens** in read-only mode: public endpoints work (`status`,
  `catalog`, `meta`); everything seat-scoped prompts the user to add a token.

### FR-2 Session, seats & identity
- **FR-2.1** Hold any number of `(player, token)` seat pairs; exactly one is the **active seat**.
- **FR-2.2** `seat <player>` switches the active seat: closes the event stream, re-fetches
  `/api/view` under the new token, re-subscribes SSE from that view's `seq`. The event log is
  per-seat (different redactions) — keep one ring buffer per seat, never mix them.
- **FR-2.3** **Hotseat mode** (`hotseat on`): after every state change, if `status.currentPlayer`
  names a seat we hold a token for and it differs from the active seat, auto-switch to it and
  announce the switch. This is how one person plays a whole game alone. Default **on** when we
  hold ≥ 2 seat tokens and stdin is a TTY; `hotseat off` disables.
- **FR-2.4** Detect and surface elimination/game-over: when phase is `GAME_OVER`, the play loop
  stops offering commands and shows the winners (from the `GameEnded` event / final view).

### FR-3 State synchronisation
- **FR-3.1** Bootstrap = `GET /api/view` → store `{seq, view}`; open SSE with
  `Last-Event-ID: seq`.
- **FR-3.2** Every SSE delivery: append `{seq, event}` to the active seat's event log (ring
  buffer, default 1000, configurable), print a formatted one-liner (unless output is suppressed at
  an open prompt — §8.1), and mark the cached view **stale**.
- **FR-3.3** The console renders board/player screens from a **fresh `/api/view` fetch when the
  cache is stale** (lazy re-fetch, not client-side event folding). Rationale: a console redraws on
  demand, not per-frame; re-fetching is simple, always consistent, and avoids re-implementing the
  applier client-side. The event log is for *narration*, not state reconstruction. (Phase 2/3 may
  revisit; not this repo's problem.)
- **FR-3.4** Reconnect per §10: automatic, exponential backoff, `Last-Event-ID` resume,
  `bootstrap-required` handling, user-visible connection-state changes.
- **FR-3.5** `sync` REPL command forces a full re-bootstrap on demand.

### FR-4 Reading the game (views)
- **FR-4.1** Status line: round, phase, current player, active seat, connection state (§8.2).
- **FR-4.2** Board overview: every placed planet with owner presence, per-area units/bases,
  order stacks (owner-only, bottom→top), routes incl. z-axis, transports (§8.3).
- **FR-4.3** Planet detail: areas with unit limits, resource card defs (type/capacity) + current
  owner/depletion, connector sides, adjacent routes (§8.4).
- **FR-4.4** Player summary (any player): faction/race, conquest points, worker pool
  (available/unavailable/working), building levels, module counts, hand size (own hand: actual
  cards), discard pile, play-area technologies, drawn-event-card count, eliminated flag (§8.5).
- **FR-4.5** Own hand view: combat cards with printed name + values + matching units, technology
  cards; resolves names via catalog (§8.6).
- **FR-4.6** Battle view when a `BattleFrame` is open: step, attacker/defender, awaited side,
  skirmish table (pairings, support, card slots with own-cards-visible/other-side-hidden),
  pending target choice / pending retreat (§8.7).
- **FR-4.7** Setup progress view while phase = SETUP: current `SetupStep`, pending decisions
  (base decision, z-axis queue) (§8.8).
- **FR-4.8** Catalog browser: look up units, combat/tech cards, planets, buildings, modules,
  factions by id or fuzzy name (§8.9).
- **FR-4.9** Event log view: last N formatted events with seq numbers; `--raw` for JSON (§8.10).
- **FR-4.10** Every view has a `--raw` variant that pretty-prints the underlying JSON verbatim
  (the "it's still a curl wrapper" escape hatch).

### FR-5 Acting (commands)
- **FR-5.1** `do` (a.k.a. `act`, and the default action of pressing Enter on an empty line during
  one's turn): fetch `/api/legal-commands`, present the drill-down menu (§7.2), submit the chosen
  command, render resulting events.
- **FR-5.2** Editable degrees of freedom: after selecting a construction/purchase command, offer
  "accept suggested payment" or open the payment editor (§7.4.1). Same pattern for
  `DiscardCombatCards` card sets, `Retreat` unit lists, `PlaceStartingForces` area assignments
  (§7.4.2–4).
- **FR-5.3** Manual composer: `compose <CommandType>` builds any of the 40 commands field-by-field
  with prompts, independent of legal-commands (for testing rejections deliberately) (§7.5).
- **FR-5.4** Raw mode: `send <json>` / `send -` (multi-line, end with `.`) posts arbitrary JSON
  verbatim (§7.6).
- **FR-5.5** Response handling: `200` → print each returned event (formatted, with seq) and
  refresh status; `422` → formatted rejection with rule id + per-variant explanation and the
  offending command echoed; `400/401/403` per §14.
- **FR-5.6** Confirmation prompt before submitting any command selected via menu (single
  keypress, shows the exact JSON that will be posted; `--yes`/config flag to disable).
- **FR-5.7** A **play loop** (`play`): the guided mode — wait for our turn (SSE-driven), on turn
  start show status + relevant view + the legal-commands menu automatically; repeat until game
  over or `Esc`/`q`. With hotseat on, this alone drives an entire game.

### FR-6 Admin
- **FR-6.1** `admin bootstrap` — interactive: players (leader names), broodWar flag, variants,
  seed, optional journal file; or resume mode (journal file + optional snapshot). Prints and
  **stores** the returned seat tokens into the session (offer to save to config). Warns about the
  view/SSE hot-replace limitation and offers guidance (restart server, then `sync`).
- **FR-6.2** `admin snapshot <file>` — trigger a durable snapshot, print watermark.
- **FR-6.3** Both refuse gracefully with a hint if no admin token is configured.

### FR-7 Meta
- **FR-7.1** `help` (global + per-command), `quit`/`exit` (clean SSE shutdown).
- **FR-7.2** One-shot CLI mode for scripting/agents (§13).
- **FR-7.3** `log file <path>` — append every sent command + received event/rejection as JSON
  lines (an audit trail; also the seed of a future replay tool). Off by default.
- **FR-7.4** All output plain-ASCII-safe; color via ANSI, auto-disabled when not a TTY or
  `NO_COLOR` is set.

---

## 4. Architecture: two layers, one hard constraint

```
┌────────────────────────────────────────────────────────────┐
│  src/tui/           Node-only terminal frontend            │
│  REPL loop, prompts (@inquirer), ANSI color, process/argv, │
│  config-file I/O, stdout writer                            │
└──────────────▲─────────────────────────────────────────────┘
               │ calls / subscribes (plain TS interfaces)
┌──────────────┴─────────────────────────────────────────────┐
│  src/core/          ISOMORPHIC (browser + Node)            │
│  transport (fetch), sse (fetch-streams parser), session,   │
│  model types, formatters (→ strings/structs, no ANSI),     │
│  command grouping/composer/editors (pure logic),           │
│  catalog index                                             │
└────────────────────────────────────────────────────────────┘
```

**The constraint:** nothing under `src/core/` may import Node built-ins (`node:*`), touch
`process`/`fs`/`readline`, or emit ANSI escapes. It uses only WHATWG `fetch`,
`ReadableStream`, `AbortController`, `TextDecoder` — all available in Node ≥ 22 *and* browsers.
Formatters return plain strings (or small structured objects `{text, tone}` where the frontend
decides color). This is what makes Phase 2 ("the browser console is a visualization of this app")
a frontend swap instead of a rewrite. Enforced by an oxlint `no-restricted-imports` rule on
`src/core/**` plus a unit test that imports every core module in a bare (non-Node-typed)
environment (§16).

Dependency direction: `tui → core`. Never the reverse. `core` modules may depend on each other
as: `session → transport, sse, model`; `format → model, catalog-index`; `commands → model,
catalog-index`; `transport/sse/model` depend on nothing internal.

State ownership mirrors the server's: the server is authoritative; `core/session` holds a cached
snapshot + staleness flag + per-seat event logs; `tui` holds only prompt-local state.

---

## 5. Module map with responsibilities & key signatures

Repository layout (files this plan commits the implementer to; tests live next to sources as
`*.test.ts`):

```
ui-console/
  package.json  tsconfig.json  .oxlintrc.json  README.md
  docs/agents/tasks/implementation.md        ← this file
  src/
    main.ts                    — entry: parse argv → one-shot mode (§13) or start tui REPL
    core/
      model/
        wire.ts                — envelope types: ApiEnvelope, CommandResponse, ViewResponse,
                                 StatusResponse, MetaResponse, SseEnvelope, BootstrapRequired
        ids.ts                 — PlayerId(string), PlanetId, UnitId{type,index}, OrderId{...},
                                 RouteId, CardId, EventCardId, ResourceCardId union, RouteEndpoint
                                 + idKey(x): string (stable stringify for Map keys / dedup)
        commands.ts            — the 40-variant Command discriminated union (§6)
        rejections.ts          — the Rejection discriminated union (§6)
        events.ts              — RedactedEvent: known-kind narrow types where rendered,
                                 fallback {'@kind': string} & Record<string, unknown>
        view.ts                — PlayerView + embedded redacted GameState shape (§6)
        catalog.ts             — Catalog JSON types (kind-tagged, schemaVersion 16)
        enums.ts               — Phase, OrderType, BuildStep, BattleStep, BattleSide, SetupStep,
                                 RegroupingStep, Side, Race, Faction, ResourceType, …
      transport/
        http.ts                — ServerClient (below)
        errors.ts              — TransportError | AuthError | ForbiddenError | BadRequestError |
                                 RejectionError{rejection} | ServerUnreachableError
      sse/
        parser.ts              — pure incremental SSE frame parser (bytes → frames) [unit-tested]
        stream.ts              — EventStream: connect/reconnect/backoff/resume (below)
      session/
        session.ts             — GameSession (below)
        seatRegistry.ts        — token↔player resolution (§11.1)
        eventLog.ts            — per-seat ring buffer {seq, event, receivedAt}
      catalogIndex.ts          — CatalogIndex: id→def lookups, name search, cost/limit accessors,
                                 graceful fallback when an id is missing (stub-catalog reality)
      format/
        event.ts               — formatEvent(ev, ctx): string           (§9.1)
        rejection.ts           — formatRejection(rej, ctx): string      (§9.2)
        idLabels.ts            — labelUnit/labelOrder/labelCard/labelPlanet/labelResourceCard…
        status.ts  board.ts  planet.ts  player.ts  hand.ts  battle.ts  setup.ts
                               — screen builders returning string[] lines (§8)
        table.ts               — minimal column aligner (no deps)
      commands/
        catalogOfCommands.ts   — COMMAND_SPECS: per-@type metadata (fields, kinds, labels) (§7.1)
        grouping.ts            — buildMenuTree(legal: Command[]): MenuNode   (§7.2) [unit-tested]
        labels.ts              — labelCommand(cmd, ctx): string (menu row text)
        paymentEditor.ts       — pure state machine for editing Map<ResourceCardId,int> (§7.4.1)
        setEditors.ts          — card-set / unit-list / area-list editor logic (§7.4.2–4)
        composer.ts            — field-by-field manual builder spec-walker (§7.5)
        serialize.ts           — toWireJson(cmd): exact strict-mode JSON (idempotent, no extras)
                                 [unit-tested against api-reference examples]
    tui/
      repl.ts                  — the interactive loop, command dispatch table (§12)
      args.ts                  — argv parsing (flags + one-shot subcommands)
      config.ts                — config file load/save (0600)
      prompts.ts               — thin wrappers over @inquirer/prompts (select/checkbox/input/confirm)
      ansi.ts                  — tone → color mapping, NO_COLOR handling
      printer.ts               — serialized async writer (SSE lines vs. open prompt, §8.1)
      playLoop.ts              — FR-5.7 guided mode
      adminCli.ts              — FR-6 flows
      oneShot.ts               — §13 subcommands
```

### `ServerClient` (`core/transport/http.ts`)

Constructed with `{baseUrl, seatToken?, adminToken?, fetchImpl?}` (injectable fetch for tests).
One method per endpoint; all return parsed, typed bodies or throw a typed error from `errors.ts`:

```ts
getHealth(): Promise<void>
getMeta(): Promise<Meta>
getStatus(): Promise<GameStatus>
getCatalog(): Promise<CatalogJson>            // cached by caller, not here
getView(): Promise<{ seq: number; view: PlayerView }>
getLegalCommands(): Promise<Command[]>
postCommand(cmd: Command): Promise<{ seq: number; event: RedactedEvent }[]>
   // 422 → throws RejectionError{rejection}; 400/401/403 → typed errors
adminBootstrap(body: BootstrapRequest): Promise<BootstrapResponse>
adminSnapshot(file: string): Promise<{ watermark: number; file: string }>
withSeatToken(token): ServerClient            // cheap derived client (seat switching)
```

Behavior: sets `Authorization`/`X-Admin-Token`/`Content-Type` correctly per endpoint; checks
`apiVersion === 1` on every response (mismatch → hard error naming the version); network-level
failures → `ServerUnreachableError` with the base URL in the message.

### `EventStream` (`core/sse/stream.ts`)

```ts
new EventStream(client, { fromSeq, onEvent, onBootstrapRequired, onStateChange, backoff? })
start(): void      stop(): void      // idempotent; stop aborts the fetch
// states: 'connecting' | 'live' | 'reconnecting' | 'bootstrapRequired' | 'stopped'
```

- Uses `fetch` + `ReadableStream` + `parser.ts` (no EventSource — we must set the
  `Last-Event-ID` **request header** ourselves and EventSource can't).
- Tracks `lastSeq` from each frame's `id:`; every reconnect sends `Last-Event-ID: lastSeq`.
- On `event: bootstrap-required` → emit `onBootstrapRequired(watermark)`, enter that state, and
  **do not** auto-reconnect (the session must re-fetch `/api/view` first and restart the stream
  from the view's own seq — §10).
- Backoff: 0.5 s → 1 → 2 → 4 → capped 15 s, full-jitter; reset on a successful frame.
- `parser.ts` is a standalone pure function `feed(chunk: Uint8Array): SseFrame[]` handling
  partial lines, multi-`data:` frames, comment lines, and CRLF — exhaustively unit-tested.

### `GameSession` (`core/session/session.ts`)

The one stateful orchestrator `tui` talks to:

```ts
seats: ReadonlyArray<{ player: string }>        activeSeat: string | null
addSeat(token): Promise<string /*player*/>      setActiveSeat(player): Promise<void>
status(): Promise<GameStatus>                    // always fresh (cheap, public)
view(opts?: {fresh?: boolean}): Promise<{seq, view}>   // cached until an event arrives (FR-3.3)
legalCommands(): Promise<Command[]>
submit(cmd): Promise<SubmitResult>               // Ok{events} | Rejected{rejection}
eventLog(seat?): ReadonlyArray<LoggedEvent>
catalog: CatalogIndex
onEvent(cb) / onConnectionState(cb) / onTurnChange(cb)   // tui subscriptions
bootstrap(): Promise<void>      resync(): Promise<void>      close(): void
hotseat: { enabled: boolean; set(on: boolean): void }
```

Owns: token registry, per-seat event logs, the single live `EventStream` for the active seat,
view cache + staleness, hotseat auto-switching (listens to its own events; on any event, fetch
status; if `currentPlayer` is a held seat ≠ active → switch + notify `onTurnChange`).

---

## 6. Typing strategy for the wire data

- **Commands (all 40) are fully and exactly typed** in `core/model/commands.ts` as a
  discriminated union on `'@type'`, matching engine api-reference §3 field-for-field (including
  nested `Attachment`, `Upgrade.Building|Module` with `@kind`, `payment` as
  `Array<{key: ResourceCardIdWire, value: number}>` in wire form). Full typing here is what makes
  the composer, serializer, and menus safe. The canonical field lists live in
  `catalogOfCommands.ts` (§7.1) and the types must agree with it (one test cross-checks).
- **Rejections are fully typed** (union on `'@kind'`, every variant + `rule: string`), because
  §9.2 writes a bespoke explanation per variant.
- **Events**: narrow types only for the kinds a formatter reads fields from (that is most of
  them, §9.1); the union ends with a `UnknownEvent {'@kind': string}` fallback so an engine
  addition degrades to raw-JSON display instead of a crash. **Never throw on an unknown kind.**
- **PlayerView / GameState**: typed to the depth the screens read — `flow` (round, frames incl.
  `SetupFrame`/`ExecutionFrame`/`BuildFrame`/`MobilizeFrame`/`BattleFrame`/`GameOverFrame`
  fields), `players`, `planets`, `routes`, `units`, `orders`(empty), `orderStacks`(via
  `PlayerView.orderStacks`), `bases`, `transports`, `resourceCards`, `eventCards`, plus
  `orderStacks`, `drawnEventCardCounts`, `handSizes`, `eventDeckSize`. Wire `PMap`s arrive as
  `{key,value}[]` arrays — model them as arrays and provide `asMap(idKey)` helpers in `ids.ts`.
- **Catalog**: typed per engine api-reference §9 with `"kind"` tags (note: *not* `@kind`).
- No runtime validation library (no zod). Trust the server (it's ours); guard only the
  entry-points that render (`??` fallbacks), and keep `--raw` always available. One shared
  `parseEnvelope` checks `apiVersion`.

---

## 7. The command flow in detail (menus, composer, editors)

### 7.1 `COMMAND_SPECS` — the per-command metadata table

One record per `@type` (all 40 from engine api-reference §3), the single source the grouping,
labels, composer, and serializer all read:

```ts
interface CommandSpec {
  type: string                       // '@type'
  phase: 'setup'|'planning'|'execution'|'build'|'mobilize'|'combat'|'regrouping'|'destroy'
  summary: string                    // one-line human description (from api-reference)
  fields: FieldSpec[]                // ordered, exact wire fields after 'player'
  editable?: EditableAspect[]        // 'payment' | 'cardSet' | 'unitList' | 'areaList'
  groupBy: string[]                  // drill-down key order for the menu (§7.2)
}
interface FieldSpec {
  name: string
  kind: 'playerId'|'planetId'|'unitId'|'orderId'|'baseId'|'transportId'|'routeId'|'cardId'
       |'eventCardId'|'resourceCardId'|'routeEndpoint'|'attachment'|'upgrade'|'payment'
       |'enum'|'int'|'intList'|'unitIdList'|'cardIdSet'|'bool'
  enumValues?: string[]              // for kind 'enum'
  optional?: boolean                 // wire: value-or-null
  prompt: string                     // composer question text
  suggestFrom?: 'view'|'catalog'     // composer suggestion source (§7.5)
}
```

The full roster to encode (grouped; fields per engine api-reference §3, omitting the leading
`player` which is always injected from the active seat):

| Phase | Commands |
|---|---|
| Setup | `ChooseFaction(faction)`, `PlacePlanet(planet, attachment?)`, `PlaceBase(planet, areaIndex)`, `DeclineBasePlacement()`, `PlaceZAxisRoute(majorEnd, minorEnd)`, `PlaceStartingForces(unitAreaIndexes, transportRoute)` |
| Planning | `PlaceOrder(type, planet)` |
| Execution | `RevealOrder(order)`, `ExecuteOrder(order)`, `TakeEventCardOption(order)` |
| Build | `PassBuildStep(order)`, `BuildWorkers(order, count, payment)`, `BuildTransport(order, route, payment)`, `BuildUnit(order, unit, areaIndex, payment)`, `BuildBase(order, areaIndex, payment)`, `PurchaseBuildingOrModule(order, upgrade, payment)` |
| Mobilize | `MoveUnit(order, unit, destAreaIndex)`, `TransportUnit(order, unit, route, destAreaIndex)`, `LiftBase(order, base, destAreaIndex)`, `PassMobilizeStep(order)` |
| Combat | `PairSkirmish(order, attackerUnit, defenderUnit)`, `UnpairSkirmish(order, skirmishIndex)`, `ConfirmArrangement(order)`, `AssignSupport(order, supportingUnit, skirmishIndex)`, `UnassignSupport(order, supportingUnit)`, `ConfirmSupport(order)`, `PlaceStandardCard(order, skirmishIndex, card)`, `PlaceReinforcementCard(order, skirmishIndex, card)`, `PlaceCombatCardFromDeck(order, skirmishIndex)`, `UnplaceCombatCard(order, skirmishIndex, slot)`, `ConfirmCardPlacement(order)`, `ResolveSkirmish(order, skirmishIndex)`, `ChooseSkirmishTarget(order, skirmishIndex, target)`, `Retreat(order, units, route?, destAreaIndex)` |
| Regrouping | `PlayEventCard(card)`, `DeclineEventCards()`, `DiscardCombatCards(cards)` |
| Destroy | `DestroyUnit(unit)`, `DestroyBase(base)`, `DestroyTransport(transport)` |

A unit test asserts `COMMAND_SPECS` covers exactly this set (a hand-kept mirror of the server's
`CommandCodec` registry — if the engine grows a command, the server's own drift test fires first;
we update both).

### 7.2 The drill-down menu (`grouping.ts`) — primary interaction

Input: the raw `Command[]` from `/api/legal-commands` (possibly hundreds of entries — e.g. every
`(planet, areaIndex)` build target). Algorithm, pure and unit-tested:

1. Group by `@type`. Single type → skip level 1. Menu rows: `spec.summary` + count, ordered by
   `spec.phase` relevance (commands of the currently open frame first — derived from the view's
   top frame).
2. Within a type, drill down along `spec.groupBy` (e.g. `PlaceOrder: ['type','planet']` → first
   pick BUILD/MOBILIZE/RESEARCH, then the planet; `BuildUnit: ['unit','areaIndex']`; `MoveUnit:
   ['unit','destAreaIndex']`). At each level show the *distinct values* of that field among the
   remaining candidates, labeled via `idLabels`/catalog (planets by printed name, units as
   `marine #2 @ char/area 1`, orders as `BUILD order (special) on char`). A level with one
   distinct value is skipped silently.
3. Leaf = exactly one command → confirmation screen (FR-5.6): human label + exact wire JSON +
   `[Enter] send · [e]dit (if editable aspects) · [Esc] back`.
4. Every menu level has `.. back` and `Esc`; the root also has `[r]efresh` (re-fetch
   legal-commands) and `[m]anual compose`.
5. Empty legal-commands list → "Nothing to do — waiting for **kerrigan** (round 3, EXECUTION)".
   In `play` mode this returns to the SSE wait; ad hoc it just returns to the prompt.

### 7.3 Frame-aware prompting ("the different subtasks")

The menu alone is correct, but the *"prompt options for … the different subtasks the player may
need to execute"* requirement means the console should say **why** these commands are on offer.
Before the root menu, print a one-line context banner derived from the view's top frame:

- `SetupFrame` → "Setup — step CHOOSE_FACTIONS" (or "you owe a base decision for char", or
  "z-axis route placement: you're up").
- `ExecutionFrame{revealed: null}` → "Your execution turn — reveal an order first."
- `ExecutionFrame{revealed}` → "Order revealed: BUILD on char — execute it or take an event card."
- `BuildFrame{step}` → "Build order on char — step UNITS (built 1/3) · pass advances to BASE".
- `MobilizeFrame` → "Mobilize on char — move/transport units, or pass to close".
- `BattleFrame{step, awaiting}` → "Battle on char area 1 — step ASSIGN_SUPPORT, defender to act".
- `RegroupingFrame` → "Regrouping — play event cards / discard to hand limit".

This is presentation only (a `format/` concern) — legality still comes exclusively from
`/api/legal-commands`.

### 7.4 Editors for the non-enumerated degrees of freedom

`legal-commands` offers *one canonical payment per candidate, not the whole payment space*; the
console must let the user deviate.

**7.4.1 Payment editor** (`paymentEditor.ts`, pure state machine; tui renders it):
- Context shown: the thing being bought + its printed `Cost{mineral, gas}` from the catalog;
  the player's worker pool (available count); every resource card the player owns with type
  (MINERAL/GAS), capacity, current workers `working` (from `WorkerPool.working`), and depletion.
- State: `Map<ResourceCardIdWire, number>` seeded from the canonical suggestion. Operations:
  `+`/`-` on a selected card, `reset`, `clear`, `done`, `cancel`.
- Live tally line: `paying 2 mineral (need 2) · 1 gas (need 1) · workers needed 3 (have 4)` —
  a *hint*, computed from catalog card types only; **no legality enforcement client-side**
  (the server's `IncorrectResourcePayment`/`InsufficientWorkers`/`IllegalResourcePayment`
  rejections are the authority and render nicely, §9.2). Includes the two permanent resources
  (`PermanentResourceId{owner,index}`) alongside area cards.
- `BuildWorkers` additionally exposes its `count` field for editing in the same screen.

**7.4.2 Card-set editor** (`DiscardCombatCards.cards`): checkbox list of the own hand
(names/values via catalog), preselected from the chosen legal command; shows target hand limit
(catalog `combatCardHandLimit` per race) vs. resulting size. Empty selection allowed (the wire
allows it).

**7.4.3 Unit-list editor** (`Retreat.units`): checkbox list of eligible units; banner shows the
`requiredCount` from the `RetreatPending` event / pendingRetreat cursor; plus `route?`
(value-or-null) and `destAreaIndex` selection.

**7.4.4 Area-list editor** (`PlaceStartingForces.unitAreaIndexes`): the list is index-aligned to
the faction's fixed catalog roster — render one row per roster unit (`#0 zerg_zergling → area ?`)
with an area picker per row, defaulted from the canonical suggestion; `transportRoute` picked
from the planet's routes.

### 7.5 Manual composer (`composer.ts`)

`compose <Type>` walks `spec.fields` in order, prompting per `FieldSpec.kind`. Suggestions come
from the current view/catalog (planets placed, own units, own orders, held cards…) but **free
entry is always allowed** — the composer's purpose includes crafting deliberately-illegal
commands to see rejections. `player` defaults to the active seat with an override prompt (to
provoke `403` intentionally). Ends at the same confirmation screen (§7.2.3).

### 7.6 Raw sender

`send <json>` / `send -` (heredoc-style multi-line, terminate with a lone `.`). Parses locally
only to verify it's syntactically JSON (server strictness does the rest), posts verbatim, renders
the response through the same result path as FR-5.5.

---

## 8. Rendering spec — every screen/view

General rules: plain text lines via `format/*` builders (core, no ANSI); `tui/ansi.ts` colorizes
by tone tags. Player coloring: stable per-seat colors assigned in join order (cyan, magenta,
yellow, green…). Everything fits 100 columns; wide tables truncate with `…`.

**8.1 Async print discipline** (`tui/printer.ts`): SSE one-liners arrive while a prompt may be
open. The printer queues lines while any inquirer prompt is active and flushes them after it
closes (with a `── while you decided ──` separator when non-empty). Never interleave into a
half-typed line. In `play` mode's wait state, lines print immediately.

**8.2 Status line** (`status` and as header of most screens):
`⏵ round 2 · EXECUTION · turn: raynor · seat: raynor (hotseat) · live@seq 214`
where `live@seq` reflects connection state: `live@N` / `reconnecting…` / `resyncing…` / `offline`.

**8.3 Board** (`board`): one block per placed planet, galaxy-ordered by id:
```
char (3 areas) ──────────────────────────────
  orders: [raynor][kerrigan][raynor]        ← bottom→top, owner colors, face-down
  a0  limit 2 · mineral(1500) owner:raynor        units: 2×marine(raynor)  BASE(raynor)
  a1  limit 3 · gas(1000) owner:—  DEPLETED       units: 3×zergling(kerrigan)
  a2  limit 2 · —                                  units: —
  routes: → tarsonis (r4, transport:raynor) · ⇅ z-axis → aiur (r9)
```
Sections for unplaced/in-hand planets during Setup (`in hand: raynor: braken, antiga`), and a
trailing line `event deck: 47 · conquest: raynor 5 · kerrigan 3`.

**8.4 Planet detail** (`planet <id>`): the §8.3 block plus connector sides (N/E/S/W,
used/free), full resource-card defs, per-area conquest values, unit limits — merged from
catalog `PlanetDef` + view state.

**8.5 Player** (`player [leader]`, default active seat): faction/race, conquest points, workers
`available 3 · unavailable 2 · working: 2 on char/a0 mineral`, building levels per track, module
counts, hand (own: card list; other: `hand: 5 cards`), discard pile (face-up, names), play-area
technologies, drawn-event-cards count, `ELIMINATED` banner if set.

**8.6 Hand** (`hand`): own combat cards grouped Standard/Reinforcement:
`#47 Assault  [maj 3/2 · min 1/1]  matches: marine, firebat` /
`#52 Stim Packs  [reinforcement]  matches: Any (+support)` — plus technology cards with cost and
outcome summary. Uses `handSizes` fallback line when viewing another seat.

**8.7 Battle** (`battle`, auto-shown on battle events): step banner + awaited side; skirmish
table:
```
#  attacker            defender             support                cards A      cards D
0  marine#2 (raynor)   zergling#1 (kerr.)   +marine#3, +ghost#1    S:#47 R:—    S:▮▮ R:▮▮
1  firebat#1           hydralisk#2          —                      S:▮▮(deck)   S:#12
```
Own placed cards show ids/names; the opposing side's unrevealed cards show `▮▮`; after
`SkirmishCardsRevealed` show both `SideResult`s (final attack/health, majorUsed, reinforcement
eligibility). Footer: pending target choice or pending retreat with required count.

**8.8 Setup** (`setup`): current `SetupStep` ladder with done/current markers, per-step detail
(claimed factions, planets drawn per player, pending base decision, z-axis queue).

**8.9 Catalog browser** (`cat unit marine`, `cat card 47`, `cat planet char`, `cat faction
kerrigan`, `cat building terran_barracks`, `cat module`, `cat search <text>`): renders the
catalog def: costs, stats (`canTargetGround/Flying`, supportValue), unlocks, hand limits,
starting rosters. Fuzzy match on printed names and ids; ambiguous → pick list.

**8.10 Events** (`events [n] [--raw]`): last n (default 20) formatted `seq  line` rows from the
active seat's log; `events --follow` streams until keypress (the `watch` experience).

---

## 9. Event & rejection formatting spec

### 9.1 Events (`format/event.ts`)

One formatter per `RedactedEvent` kind — **every kind in engine api-reference §5/§6 gets a
case**; unknown kinds fall back to `«KindName» {json}`. Style: past-tense one-liners, ids through
`idLabels`, viewer-aware (the formatter receives `{viewerSeat, catalog, playersById}`). The full
kind list to cover (≈60): the setup group (`SetupStepAdvanced`, `FirstPlayerDetermined`,
`FactionChosen`, `EventDeckAssembled`(size only), `PlanetsDrawn`, `PlanetPlaced`,
`NavigationRouteCreated`, `BaseDecisionPending`, `BasePlaced`, `BasePlacementDeclined`,
`ZAxisRoutePlacementBegan`, `ZAxisRouteCreated`, `ZAxisRouteUnplaceable`,
`StartingForcesPlaced`, `FactionDecksSplit`, `StartingHandDrawn`), round flow (`OrderPlaced`,
`PlanningPhaseBegan`, `ExecutionPhaseBegan`, `RegroupingPhaseBegan`, `OrderRevealed`,
`OrderReturned`, `ExecutionTurnAdvanced`, `EventCardDrawn`), build (`BuildingStarted`,
`BuildStepAdvanced`, `WorkersBuilt`, `TransportBuilt`, `UnitBuilt`, `BaseBuilt`,
`BuildingPurchased`, `ModulePurchased`), mobilize/destroy (`MobilizationStarted`, `UnitMoved`,
`BaseMoved`, `UnitDestroyed`, `BaseDestroyed`, `TransportDestroyed`), regrouping
(`RegroupingStepAdvanced`, `ResourceCardLost/Gained`, `WorkersRetrieved`,
`ConquestPointsGained`, `EventCardsRevealedToOwner`, `EventCardExecuted`,
`EventCardsDiscardedUnexecuted`, `HandLimitExceeded`, `CombatCardsDiscarded`,
`HandLimitSatisfied`, `FirstPlayerPassed`), combat (`OrderTokenPlacedInBattle`,
`BattleStepAdvanced`, `CombatCardsDrawn`, `SkirmishPaired/Unpaired`, `BattleSideAwaited`,
`SupportAssigned/Unassigned`, `StandardCardPlaced`, `ReinforcementCardPlaced`,
`CombatCardUnplaced`, `CombatCardPlacedFromDeck`, `SkirmishCardsRevealed`,
`SkirmishTargetChoiceAwaited`, `SkirmishResolved`, `BattleOutcomeDetermined`, `RetreatPending`,
`BattleConcluded`), endgame (`GameEnded`, `PlayerEliminated`).

Representative templates (implementers extend the style to all kinds):

| Event | Line |
|---|---|
| `OrderPlaced` | `raynor placed a face-down order on char` (type hidden by design — never guess it) |
| `OrderRevealed` | `raynor revealed BUILD on char` *(type via the OrderId in the event)* |
| `UnitBuilt` | `raynor built marine #3 on char/area 0 (2 this order) — paid: char/a0 ×1` |
| `EventCardDrawn` | `kerrigan drew an event card` (identity hidden from everyone) |
| `StartingHandDrawn` (own) | `you drew your starting hand: Assault, Assault, Dropship, …` |
| `StartingHandDrawn` (other) | `kerrigan drew her starting hand` *(fields empty for us — detect and degrade)* |
| `StandardCardPlaced` (own) | `you placed #47 Assault on skirmish 0` |
| `StandardCardPlaced` (other) | `kerrigan placed a face-down standard card on skirmish 0` |
| `SkirmishCardsRevealed` | `skirmish 0 revealed — attacker 4/2 (Assault+reinf.) vs defender 3/3 (Rush): …` |
| `GameEnded` | `🏁 GAME OVER — NORMAL victory: raynor` |

Redaction-awareness rule: any formatter reading an owner-only field (`hand`, `cards`,
`standardCard`…) must branch on presence/emptiness, never on `viewer === owner` alone (the wire
already encodes visibility; empty/null means "not for you").

### 9.2 Rejections (`format/rejection.ts`)

`422` responses render as a three-part block: ① headline `✗ Rejected: NotYourTurn — it's
kerrigan's turn (you acted as raynor)`, ② one bespoke sentence per variant using its typed
fields (all variants from engine api-reference §4 — turn/phase, planning, execution, build,
destroy, regrouping, setup/galaxy, mobilize, combat groups), ③ footer `rule: PLAN_BG_020`.
Every variant gets a case; unknown variants fall back to `@kind` + raw fields. This table is the
console's "explain why not" feature and must be complete — it is unit-tested for exhaustiveness
against the typed union (§16).

### 9.3 Id labels (`format/idLabels.ts`)

`UnitId{type,index}` → `marine #2` (catalog printed name, fallback raw key);
`OrderId` → `BUILD order[0] of raynor` (+`special` marker); `ResourceCardId.AreaResourceCardId` →
`char/a0 (mineral)`; `PermanentResourceId` → `permanent #1 of raynor`; `RouteId` + view lookup →
`route r4 (char ↔ tarsonis)`; `CardId`/`EventCardId` → `#47 Assault` via catalog with graceful
`#47` fallback (stub-catalog reality, FR of §2).

---

## 10. SSE, reconnect & state-sync spec

The session's stream lifecycle (states in `EventStream`, orchestration in `GameSession`):

1. **Bootstrap**: `getView()` → `{seq, view}`; cache view; `EventStream.start({fromSeq: seq})`.
2. **Live**: each frame → append to log, mark view stale, notify `tui` (print line; in hotseat,
   maybe switch seats; in `play`, maybe wake the menu).
3. **Connection drop / overflow-close**: stream state `reconnecting`, backoff-retry with
   `Last-Event-ID: lastSeq`. Print one status line on state change, not per attempt.
4. **`bootstrap-required`**: stream stops; session runs the full bootstrap (step 1) — the new
   view's `seq` is the resume point (never the control frame's watermark); print
   `⟳ fell behind — resynced from snapshot (seq 4021)`.
5. **Seat switch** (§11.2): stop stream, bootstrap under the new token.
6. **`sync`** (FR-3.5): same as 4, user-triggered.
7. **Shutdown**: `close()` aborts the fetch, flushes the log-file writer if enabled.

Duplicate/gap discipline: the server guarantees gap-free/dup-free within the scheme, but the
session still ignores any frame with `seq <= lastSeen` (cheap belt-and-braces) and logs (not
crashes) on a gap, then triggers a resync.

Command POST + SSE interplay: `postCommand`'s `200` body returns the same events that also
arrive on the feed. The session uses the POST response only for *immediate rendering* of the
result; log insertion is driven by the SSE copies, deduped by `seq` (so the log has one entry per
event regardless of arrival order).

---

## 11. Seats, hotseat mode & admin

**11.1 Token→seat resolution** (`seatRegistry.ts`): a token is opaque; to learn whose it is,
call `GET /api/view` with it and read `view.player`. Done once per added token; failure (`401`)
→ clear message "token not accepted by server". `GET /api/meta.players` gives the full seat
roster to display which seats we do/don't hold.

**11.2 Switching** re-bootstraps entirely (view + stream) under the new token — per-seat
redaction means *nothing* cached under the old seat carries over except its own event log, which
is kept for later display but frozen while inactive. (Deliberate simplification: one live stream
at a time. Concurrent per-seat streams are a possible later enhancement — noted in §19.)

**11.3 Admin** flows (FR-6): interactive prompt sequences in `tui/adminCli.ts`, calling
`ServerClient.adminBootstrap/adminSnapshot`. Bootstrap response's `seats[]` tokens are
auto-added to the registry; then print the hot-replace warning verbatim: *"note: this server
keeps /api/view and /api/events on the old game until the process restarts — restart the server,
then run `sync`"*, and do **not** auto-bootstrap into the stale observe path.

---

## 12. REPL command reference (the UX contract)

Prompt: `sc raynor ▸ ` (active seat, colored; `sc ▸` when seatless). Line-based commands with
`@inquirer` menus inside flows. All commands support `help <cmd>`. Unambiguous prefixes accepted
(`st` → `status`).

| Command | FR | Behavior |
|---|---|---|
| *(empty line / Enter)* | 5.1 | If it's the active seat's turn → open the `do` menu; else print status line. |
| `do` / `act` | 5.1 | Legal-commands drill-down menu (§7.2–7.3). |
| `play` | 5.7 | Guided loop: wait on SSE → on our turn show context + menu → repeat until `q`/game over. |
| `status` | 4.1 | Status line (§8.2). |
| `board` | 4.2 | Board overview (§8.3). |
| `planet <id>` | 4.3 | Planet detail (§8.4). |
| `player [leader]` | 4.4 | Player summary (§8.5). |
| `hand` | 4.5 | Own hand (§8.6). |
| `battle` | 4.6 | Battle view (§8.7); "no battle open" otherwise. |
| `setup` | 4.7 | Setup progress (§8.8). |
| `cat <what> [query]` | 4.8 | Catalog browser (§8.9). |
| `events [n] [--follow] [--raw]` | 4.9 | Event log / live tail (§8.10). |
| `legal [--raw]` | 5.1 | Flat listing of legal commands (labels; `--raw` JSON) without entering the menu. |
| `compose <Type>` | 5.3 | Manual field-by-field builder (§7.5). |
| `send <json> \| send -` | 5.4 | Raw JSON post (§7.6). |
| `seat [player]` | 2.2 | List held seats / switch active seat. |
| `seat add <token>` | 2.1 | Add + resolve a token (§11.1). |
| `hotseat on\|off` | 2.3 | Toggle auto-seat-switching. |
| `sync` | 3.5 | Force re-bootstrap. |
| `view --raw` | 4.10 | Dump the cached/fresh PlayerView JSON. |
| `admin bootstrap` | 6.1 | Interactive provisioning (fresh / fresh+durable / resume). |
| `admin snapshot <file>` | 6.2 | Durable snapshot. |
| `connect [url]` / `connect save` | 1.1–1.2 | Show/change base URL; persist config. |
| `log file <path> \| off` | 7.3 | JSONL audit logging. |
| `help [cmd]`, `quit` | 7.1 | Help / clean exit. |

`--raw` is accepted by every view command (FR-4.10). Unknown command → suggestion via nearest
match.

---

## 13. One-shot (non-interactive) CLI mode

`sc-console <subcommand>` (any subcommand present ⇒ no REPL; plays well with scripts, CI, and
AI agents — and is the natural smoke-test harness for Phase 2/3 work):

```
sc-console status|meta|health|catalog            # public reads; exit 0/1
sc-console view [--raw] [--seat <player>]
sc-console legal [--raw] [--seat <player>]
sc-console send '<json>' [--seat <player>]        # or '-' to read stdin
sc-console events --follow [--from <seq>]         # stream formatted lines to stdout
sc-console bootstrap --players a,b [--seed N] [--brood-war] [--journal <f>] [--resume-journal <f>]
sc-console snapshot <file>
```

Flags: `--base <url>`, `--token <t>` / `--seat <player>` (pick among configured seats),
`--admin-token <t>`, `--json` (machine output: raw JSON to stdout, nothing else), `--no-color`.
Exit codes: `0` ok · `1` transport/HTTP error · `2` rejection (`422`) · `3` usage error. In
`--json` mode a rejection prints the rejection JSON on stdout and exits 2 — scriptable.

---

## 14. Error handling matrix

| Failure | Where | Console behavior |
|---|---|---|
| Server unreachable / DNS / refused | any call | `✗ cannot reach http://localhost:7070 — is the server running? (./gradlew run in server/)`; REPL keeps running; one-shot exits 1. |
| `401` | any seat call | `✗ token rejected for this call — check/refresh seat token (server prints them at startup)`. |
| `403` | `send`/`compose` as wrong player | `✗ forbidden: command.player ≠ your seat (you are raynor)` — expected when provoked deliberately. |
| `400` | send/compose | `✗ server could not decode the command (strict mode: exact fields, no extras)` + body echo. |
| `422` | any submit | §9.2 formatted rejection; back to the menu/prompt (in `play`, reopen the menu). |
| `apiVersion ≠ 1` | any response | Hard error naming both versions — do not continue. |
| SSE drop / overflow close | stream | Silent backoff-reconnect with resume; status-line change only (§10.3). |
| `bootstrap-required` | stream | Auto re-bootstrap from `/api/view` (§10.4). |
| seq gap detected | session | Warn + auto `sync` (§10). |
| Catalog id miss | formatters | Raw-id fallback labels — never throw (stub catalog, §2). |
| Unknown event `@kind` / rejection `@kind` | formatters | Generic raw rendering — never throw (§6). |
| Ctrl-C | tui | First: cancel current prompt/flow; second (or at bare prompt): clean `quit`. |

---

## 15. Toolchain, repo scaffold & conventions

- **Node ≥ 22** (`engines` pinned): native `fetch`, WebStreams, stable test-less runtime needs
  nothing more. **TypeScript ~5.x/6.x strict** (match `ui-browser`'s strictness:
  `noUnusedLocals`, `noUnusedParameters`, `verbatimModuleSyntax`, `import type` discipline).
- **Runtime deps (exactly two):** `@inquirer/prompts` (select/checkbox/input/confirm) and
  `picocolors` — both `tui/`-only. `core/` has **zero runtime dependencies**.
- **Dev deps:** `typescript`, `vitest`, `oxlint`, `tsx` (dev runner). Build = `tsc` to `dist/`,
  `bin` entry `sc-console` → `dist/main.js`.
- **Scripts:** `npm run dev` (tsx REPL against localhost), `npm run build` (`tsc -b`, must be
  clean), `npm run lint` (oxlint, silent on success), `npm test` (vitest run) — mirroring
  `ui-browser`'s green-bar definition.
- **Isomorphism enforcement:** oxlint `no-restricted-imports` denying `node:*` under
  `src/core/**` + the §16 bare-import test.
- **Docs:** `README.md` (what/run/connect quickstart); `docs/design/` to be written **as-built**
  after implementation (Phase 2 will depend on it); this plan stays under `docs/agents/tasks/`.
- **Git:** work directly on `main` of the `ui-console` repo (already init'd; remote
  `git@github.com:sc-boardgame/ui-console.git`). Commit per milestone at minimum; push regularly.

---

## 16. Testing plan

Unit tests (vitest, `*.test.ts` beside sources) are **mandatory for all core logic**; `tui/` is
kept thin enough to not need DOM/TTY test rigs.

| Module | Cases |
|---|---|
| `sse/parser` | frame splitting across chunk boundaries; multi-`data:`; `event:`/`id:` fields; CRLF; comments; the `bootstrap-required` frame; garbage resilience. |
| `sse/stream` | (with injected fake fetch) resume header sent with lastSeq; backoff sequence; bootstrap-required → no auto-reconnect; stop() aborts. |
| `transport/http` | (injected fetch) header injection per endpoint; apiVersion check; each error status → typed error; 422 → `RejectionError` carrying the rejection. |
| `commands/serialize` | golden wire JSON for representative commands incl. the api-reference examples (`PlaceOrder`, `PurchaseBuildingOrModule` with `@kind` upgrade + payment entries, `DeclineEventCards`); property: serialization emits exactly `['@type','player',...spec.fields]` — no extras (strict-mode safety). |
| `commands/catalogOfCommands` | covers exactly the 40-command roster; groupBy fields exist in fields list. |
| `commands/grouping` | drill-down tree from synthetic legal lists (many `PlaceOrder`s, mixed types, single-command list, empty list); single-value level skipping. |
| `commands/paymentEditor` + `setEditors` | seeding from canonical; +/- clamping at 0; tally math; reset/cancel semantics. |
| `format/event` | one assertion per implemented kind (viewer-aware branches: own vs other `StartingHandDrawn`, hidden card placements); unknown-kind fallback. |
| `format/rejection` | **exhaustiveness**: a type-level/`switch`-completeness test that every Rejection variant has a bespoke message; spot-check texts. |
| `format/*` screens | golden-string tests on a hand-written fixture `PlayerView` (a small 2-planet mid-game state + a battle state) — the fixture doubles as living documentation of the view shape. |
| `session` | (fake client + fake stream) bootstrap; stale-view invalidation on event; POST/SSE dedup by seq; seat switch resets stream + preserves per-seat logs; hotseat auto-switch on turn change. |
| `catalogIndex` | lookups, fuzzy search, missing-id fallbacks. |
| core isomorphism | a test file that imports every `src/core/**` module and asserts none touched `process`/`require` of node builtins (build-level guarantee alongside the lint rule). |

**Integration (optional, gated):** `npm run test:live` — a script (not part of `npm test`) that
expects a running server on `SC_BASE`, then: health → meta → bootstrap two seats' clients from
startup-printed tokens passed via env → plays the opening of Setup (both `ChooseFaction`s) via
`legal-commands` → asserts SSE delivery of `FactionChosen` on both seats. Manual-run only (the
server is a sibling repo; CI wiring is out of scope for Phase 1).

**Manual acceptance session** (§18) is the final gate — scripted in the README so any agent can
re-run it.

---

## 17. Milestones C0–C7 with definitions of done

Each milestone ends green (`build` clean, `lint` silent, `test` passing) and committed.

- **C0 — Scaffold.** package.json/tsconfig/oxlint/vitest, layout tree from §5, `main.ts` printing
  version, README stub. *DoD: `npm run build|lint|test` all green on the empty skeleton.*
- **C1 — Transport + model + one-shot reads.** `core/model/*` (types §6), `ServerClient`,
  errors, `catalogIndex`; one-shot `status|meta|health|catalog|view --raw|legal --raw|send`.
  *DoD: against a running server, all read subcommands work; unit tests for http/serialize
  roster in place.*
- **C2 — SSE.** `parser` + `stream` + session bootstrap/resume/log; one-shot `events --follow`;
  event formatters for the setup + round-flow groups (rest may fall back). *DoD: kill/restart
  server mid-follow → stream resumes with no lost seq; parser tests exhaustive.*
- **C3 — REPL + views.** `tui` REPL, printer discipline, config/args, seat add/switch; screens
  `status/board/planet/player/hand/setup/events/cat`. *DoD: full read-only browsing of a live
  game from two different seats.*
- **C4 — Acting.** `COMMAND_SPECS` complete (40), grouping menu, labels, confirmation,
  submit/result path, rejection formatter complete, `compose`, `send -`. *DoD: Setup phase
  playable entirely via menus (factions → planets → bases → z-axis → starting forces).*
- **C5 — Editors + battle.** payment editor, card-set/unit-list/area-list editors, battle view,
  combat + build + regrouping event formatters complete (all ~60 kinds now bespoke). *DoD: a
  full round incl. a build order with edited payment and a battle through retreat playable.*
- **C6 — Play loop + hotseat + admin.** `play`, hotseat auto-switch, `admin bootstrap/snapshot`,
  `log file`, `sync`. *DoD: §18 acceptance run passes.*
- **C7 — Polish + as-built docs.** help texts, color pass, README quickstart, write
  `docs/design/` as-built (architecture, module map, the core/tui seam Phase 2 will consume),
  update this file's status header. *DoD: docs merged; tag `v0.1.0`.*

---

## 18. Acceptance criteria for Phase 1

The phase is done when one person, with the server freshly started (`cd server && ./gradlew
run`), can do all of the following **using only `sc-console`** (no curl, no hand-written JSON
except where the step says so):

1. Configure both printed seat tokens (`seat add` ×2), see them resolved to `player1`/`player2`.
2. `play` with hotseat on: complete the entire **Setup** phase via menus (factions, both planet
   rounds with attachments, base decisions, z-axis routes, starting forces with the area-list
   editor).
3. Play at least **two full rounds**: place all orders (Planning), reveal/execute Build and
   Mobilize orders, build a worker/unit with a hand-edited payment, trigger and resolve a
   **battle** end-to-end (pairing, support, cards incl. one from-deck placement, resolution,
   retreat), and pass through Regrouping (event-card step + hand-limit discard via the card-set
   editor).
4. At any point: inspect board/planet/player/hand/battle views and the event log; every event so
   far reads as a sensible sentence, no raw-JSON fallbacks for base-game events.
5. Provoke and read at least three distinct rejections (e.g. `NotYourTurn` via seat mismatch,
   `WrongBuildStep` via compose, an `IncorrectResourcePayment` via the payment editor) — each
   rendered with its rule id and a bespoke explanation.
6. Kill the network path (stop server, restart it) mid-game with a durable journal: console
   reconnects/resyncs and play continues. *(Requires bootstrapping with `journalFile` first —
   done via `admin bootstrap`.)*
7. Drive one scripted step from a shell: `sc-console legal --json | jq '.[0]' | sc-console send -
   --seat player1`.
8. `npm run build` clean, `npm run lint` silent, `npm test` all green; no `node:` imports under
   `src/core/`.

---

## 19. Non-goals, risks & open questions

**Non-goals (Phase 1):** anything graphical; embedding in `ui-browser` (Phase 2 — served by the
`core/tui` split, not built now); wiring UI elements to commands (Phase 3); multi-game/matchmaking
(server doesn't have it); client-side legality checking; event-folding client state (FR-3.3
chose refetch); localization; Brood War specifics beyond passing the `broodWar` flag through
admin bootstrap.

**Risks / notes for implementers:**
- The **stub catalog** at `/api/catalog` (real shape, M1 fixture content) means name lookups will
  miss for many ids today — the graceful-fallback rule (§9.3, §14) is what keeps the console
  usable now and automatically better when the server serves the real catalog.
- `legal-commands` size in mid/late game could be large (hundreds of move/build variants); the
  grouping algorithm (§7.2) is the mitigation — keep it lazy (group counts computed per level,
  not a fully materialized tree).
- Engine/server evolve (M9 abilities, M10 research will add commands/events). The unknown-kind
  fallbacks (§6) keep the console non-crashing; the `COMMAND_SPECS` roster test documents the
  update point.
- The admin hot-replace observe limitation (§2) is a server bug we route around with a warning;
  don't build cleverness on top of it.

**Open questions (deliberately decided here; revisit only if implementation contradicts):**
- *Language/runtime:* Node 22 + TypeScript — chosen for Phase 2 code sharing with the browser.
- *Prompt library:* `@inquirer/prompts` — chosen; if its ESM/typing friction bites, fall back to
  hand-rolled `readline` menus behind `tui/prompts.ts` (the wrapper exists precisely so this is
  swappable).
- *One stream vs. per-seat streams in hotseat:* one stream (switch re-bootstraps). Concurrent
  streams are a possible C7+ enhancement if switching feels slow — measure first.
