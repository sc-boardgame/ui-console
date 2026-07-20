# 7. The terminal frontend

Everything under `src/tui/` plus `src/main.ts`. Node-only by design; thin — the logic lives in
core, and the one genuinely logical helper (prefix/nearest-match command resolution,
`match.ts`) is pure and unit-tested.

## Startup (`main.ts`)

`parseArgs` → any one-shot subcommand dispatches to `oneShot.ts`; otherwise the REPL starts.
Connection resolution: flags > env (`SC_BASE`, `SC_SEAT_TOKENS` comma-separated,
`SC_ADMIN_TOKEN`) > config file (`./sc-console.json`, then
`~/.config/sc-console/config.json`; saved `0600` — tokens are secrets). Startup sequence:
`getHealth` (unreachable → friendly hint, degraded REPL where `connect <url>` recovers) →
meta/status/catalog → banner → `addSeat` per token (`seat resolved: player1`) → hotseat
defaults ON with ≥ 2 seats on a TTY.

## The REPL (`repl.ts`)

`node:readline/promises` for the top-level prompt (`sc player1 ▸`, seat-colored); `@inquirer`
(via the `prompts.ts` wrappers) for menus inside flows. Dispatch per the plan §12 table with
unambiguous-prefix matching and nearest-match suggestions. Empty line = context-sensitive: on
your turn it opens the do-menu, otherwise prints the status line. Ctrl-C: first press hints,
second within 2 s (or Ctrl-D) exits cleanly. Every dispatch is wrapped in the §14 error
matrix — typed transport errors print their matrix message and the REPL continues;
`ApiVersionError` alone is fatal.

**Print discipline** (`printer.ts` + `prompts.ts`): live SSE narration lines
(`  36  player2 placed a face-down order on Braken`, seq dimmed) arrive asynchronously. While
any inquirer prompt is open the Printer queues them, flushing under a
`── while you decided ──` separator when the prompt closes; at the bare readline prompt they
print immediately, clearing and re-drawing the partially-typed input line. Prompts suspend the
printer via a module-level hook (`setPromptPrinter`), so no flow can forget.

## The do-menu (`doMenu.ts` + `composeFlow.ts` + `editors.ts`)

Three hard-won behaviors (all born from live two-console play):

- **Redraw-per-prompt.** While the play frame is up (`ctx.frameRedraw`), every menu level,
  confirmation round, and editor iteration first redraws the frame and re-prints the
  banner — an interaction never *stacks* prompt remnants, so the header can't scroll away.
  The frame itself is height-budgeted (`renderFrame`): the events pane shrinks first, then
  the board truncates with an honest note.
- **Menus auto-refresh on events.** A menu built from `legal-commands` goes stale the moment
  another seat acts (its own console, or the hotseat's other seat). The menu tracks the
  session's `lastSeq` at build time and rebuilds legal list + banner + tree whenever events
  arrived — stale options (e.g. a faction someone already claimed) disappear instead of
  harvesting rejections.
- **Rejections don't re-confirm dead commands.** On a `422`, a command with editable aspects
  loops back to its confirmation (the point of the editors); a non-editable one returns to
  the menu with the rejection as a one-shot `ctx.stickyNotice` above the next render. Menu
  navigation itself is explicitly local — the root says `[close menu]`, and a standing hint
  states nothing reaches the game until Send is confirmed.

`session.legalCommands()` → empty ⇒ `Nothing to do — waiting for <player> (round R, PHASE)`.
Otherwise a frame-aware context banner derived from the view's top frame
(`Build order on Braken — step UNITS (built 1/3) · pass advances to BASE`, battle step +
awaited side, …) — presentation only; legality remains the server's — then navigation over
`buildMenuTree` with `.. back` at every level and `[refresh]`/`[manual compose]` at the root.
A leaf reaches the confirmation screen: `labelCommand` line + the exact `toWireJson` JSON +
Send / Edit / Back (Edit only when the spec declares editable aspects; `--yes` skips
confirmation). Send → `session.submit`: accepted ⇒ a ✓ line (events already narrate via the
session's single print path — never printed twice); rejected ⇒ the three-line formatted
rejection, back to the confirmation to edit or back out.

Editors drive the pure core state machines interactively: payment (per-card rows with +/-,
live tally, reset/clear), card-set and unit-list checkboxes (preseeded from the chosen legal
command), starting-forces per-roster-row area picks.

## Guided mode (`playLoop.ts`)

`play` loops: fetch status → if it's the active seat's turn (or `currentPlayer` is null but
legal commands exist — real during Setup's queued decisions) run one do-menu pass; otherwise
await a turn-change/event signal (15 s re-poll fallback). Exits on menu-cancel, **Ctrl-C**,
or `GAME_OVER`, announcing the winners. With hotseat on, `play` alone drives an entire
two-seat game.

**On a TTY, play mode is full-screen.** It enters the terminal's *alternate screen buffer*
(`\x1b[?1049h`, the less/vim mechanism — the user's scrollback is preserved underneath) and
redraws one composed frame on every loop iteration: the bold status line, a rule, the board —
or the battle view whenever a `BattleFrame` is open — a recent-events pane (last 6, from the
seat's event log), and the waiting line or the menu beneath. While the play screen is active,
`ctx.playScreenActive` suppresses the REPL's inline event narration (events reach the frame's
pane instead — same log, single source, nothing prints twice), and any event/turn change
wakes the wait and triggers a redraw, so the opponent's moves update the board live. Leaving
play mode restores the normal buffer and prints the exit/game-over line into ordinary
scrollback. Piped/non-TTY runs keep the plain line-based behavior. This is a deliberate
frame-redraw design, not a widget TUI (blessed/ink): zero new dependencies, and hookup
Phase 2 re-renders `core/` in the browser anyway.

Two subtleties learned the hard way:

- **The null-current-player trap.** During Setup, `/api/status` often reports
  `currentPlayer: null` while exactly one seat has legal commands (e.g. the
  randomly-determined first faction chooser) — and the session's own hotseat switch keys off
  `currentPlayer`, so it can't help. Before waiting, the loop therefore probes each *other
  held seat's* own `legal-commands` (per-seat token, `session.legalCommandsFor`) and
  hotseat-switches to whichever can act.
- **Interruptible waits.** Ctrl-C reaches the process two ways: as a readline keypress at the
  bare prompt (double-press quits) and as a real `SIGINT` while readline is paused inside a
  flow. Both route to one handler; during a flow it latches `ActivitySignal.interrupt()`,
  which wakes the play loop's wait and is consumed as "leave play mode". Prompts themselves
  map Ctrl-C to the `CANCEL` sentinel, so every waiting state of play mode has an exit.

## One-shot mode (`oneShot.ts`)

`status|meta|health|catalog|view|legal|send|events|bootstrap|snapshot` — no REPL, no session;
a bare `ServerClient` (plus a real `EventStream` for `events --follow [--from N]`). `--json`
emits machine JSON only. Exit codes: `0` ok · `1` transport/HTTP error (stderr) · `2` rule
rejection (rejection to stdout — scriptable) · `3` usage error. `send` takes inline JSON or
`-` (stdin), enabling the acceptance loop:
`legal --json | pick one | send -` — which drove the whole Setup phase during verification.

## Admin (`adminCli.ts`)

Interactive fresh / fresh-durable / resume bootstrap and snapshot, gated on a configured admin
token (graceful hint otherwise). Returned seat tokens are auto-registered and offered for
config-save. Always prints the server's known hot-replace limitation verbatim (view/SSE stay
on the old game until the server process restarts — restart, then `sync`).

## Audit log (`logger.ts`)

`log file <path>` appends JSONL — `{ts, seq, event}` per received event, `{ts, sent}` per
submitted command — an audit trail and the seed of a future replay tool. `log off` stops.
