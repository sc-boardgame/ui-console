# ui-console — As-Built Design Reference

What the shipped console actually is, decomposed by concern. Complements:

- [`../agents/tasks/implementation.md`](../agents/tasks/implementation.md) — the original
  Phase-1 implementation plan (the *intent*; where it and the code disagree, this folder and
  the code win — deviations are called out per chapter).
- [`../quickstart.md`](../quickstart.md) — how to run and play.
- The wire contract this app consumes:
  [`server/docs/api-reference.md`](https://github.com/sc-boardgame/server/blob/HEAD/docs/api-reference.md) (transport) and
  [`rulesEngine/docs/api-reference.md`](https://github.com/sc-boardgame/rulesEngine/blob/HEAD/docs/api-reference.md) (data).

## Chapters

| # | Chapter | Covers |
|---|---------|--------|
| 1 | [Overview & principles](01-overview.md) | What the console is, the three load-bearing product ideas, phase context. |
| 2 | [Architecture & module map](02-architecture.md) | The isomorphic-core/tui split, every module, dependency rules. `core` is now consumable as `./core` (Phase 2). |
| 3 | [Transport & SSE](03-transport-and-sse.md) | `ServerClient`, typed errors, the SSE parser, `EventStream` reconnect states. |
| 4 | [Session & state](04-session-and-state.md) | `GameSession`, seats, event logs, view caching, hotseat. |
| 5 | [The command layer](05-command-layer.md) | `COMMAND_SPECS`, menu grouping, strict serialization, editors, composer. |
| 6 | [Formatting & screens](06-formatting-and-screens.md) | Event/rejection formatters, redaction rules, every screen. |
| 7 | [The terminal frontend](07-tui.md) | REPL, print discipline, do-menu flow, play loop, one-shot CLI, admin. |
| 8 | [The wire-contract drift alarm](08-drift-alarm.md) | Why duplication with the engine is accepted, and the manifest system that guards it. |
| 9 | [Testing](09-testing.md) | The 545-test suite (23 files, as of Iteration 5), file by file, and what each layer's tests prove. |

## The three load-bearing decisions (read these first if nothing else)

1. **Legality lives on the server, always** (ch. 5) — the primary interaction is *fetch
   `legal-commands` → group → pick → POST verbatim*. The console never re-implements a game
   rule; its only additions are labels, grouping, and editors for the degrees of freedom the
   server deliberately doesn't enumerate (payments, card sets, unit lists).
2. **`src/core/` is isomorphic** (ch. 2) — no Node APIs, no ANSI, WHATWG fetch/streams only,
   enforced by test. Phase 2 of the hookup plan embeds this console in `ui-browser` as a
   visualization; that becomes a frontend swap, not a rewrite.
3. **Render from the view, narrate from the events** (ch. 4) — screens re-fetch `/api/view`
   when stale rather than folding events client-side; the event stream exists for narration
   and wake-ups. The redacted view and the redacted event feed can never disagree (server
   guarantee), so this is always consistent and needs no client-side applier.
