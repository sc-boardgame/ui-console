# 1. Overview & principles

## What this is

`sc-console` is a terminal client for the single-game server (`../server`, Javalin on `7070`):
an interactive REPL that can play *StarCraft: The Board Game* end to end — Setup through
Planning/Execution/Combat/Regrouping to Game Over — plus a non-interactive one-shot CLI for
scripting. It is deliberately "a much more user-friendly curl wrapper": every HTTP/SSE surface
the server exposes becomes a menu, a prompt, or a readable line of text, and `--raw` always
drops back to the underlying JSON.

This is **Phase 1** of the three-phase hookup plan
(`ui-browser/docs/agents/tasks/hookup1-plan/prompt.md`):

1. **This repo** — a standalone console application that can fully play a game.
2. `ui-browser` grows a console panel that is a *visualization of this application* — served
   by the isomorphic-core split (ch. 2), not by new code here.
3. Existing `ui-browser` UI elements execute commands through the same interface.

## Product principles (as built)

- **The server already knows what's legal.** `GET /api/legal-commands` returns fully-formed,
  ready-to-POST command objects; the property the engine test suite enforces is that every
  offered command is accepted and vice versa. So the console's main loop is: fetch → group
  into a drill-down menu → user picks → POST verbatim. No client-side rulebook exists, and
  none may be added.
- **Per-seat redaction is real, not cosmetic.** Two seats receive different projections of
  the same `seq`. The console therefore holds one *active seat*, keeps one event log per
  seat, and re-bootstraps (view + SSE) on every seat switch. Formatters branch on field
  *presence* (the wire already encodes visibility), never on "am I the owner".
- **Tolerant by design.** Unknown event/rejection kinds render as raw JSON instead of
  crashing; missing catalog entries degrade to raw ids. The engine is still growing — M8
  combat, M9 combat abilities/keywords, M10 research/special orders, and M11 event-card
  effects are all supported as of Iteration 5's engine catch-up (M12 Brood War still ahead) —
  the console must survive contract growth gracefully, and the drift alarm (ch. 8) turns
  silent growth into a named test failure.
- **Everything important is pure and tested.** Terminal I/O is a thin shell; parsing,
  grouping, serialization, formatting, session logic are pure modules with colocated vitest
  suites (545 tests across 23 files as of Iteration 5, ch. 9).

## Status

Implemented and verified against a live server: the scripted pick-first-legal loop drove the
entire Setup phase (factions, planet placement with attachments, base decisions, z-axis
routes with a forced bounce, starting forces, deck split, starting hands) into Round 1
Planning; rejections (`422`), impersonation (`403`), SSE resume-from-zero replay, and hotseat
switching all exercised for real. `npm run build` clean, `npm run lint` silent, `npm test`
545/545 across 23 files (M9 combat abilities/keywords, M10 research/special orders, and M11
event-card effects all mirrored as of Iteration 5 — the drift alarm is green at 65/115/118; see
ch. 8). Iteration 5's own live end-to-end verification (a real two-seat game driven over HTTP
from Setup to `GAME_OVER`, `ui-browser/docs/agents/tasks/iteration5/live-verification.md`)
additionally exercised `PassResearchStep`, `PlayEventCard` with a `GainUnitsChoice` resolution,
and the planet-scoped `RevealOrder` for real, against the server this console talks to.
