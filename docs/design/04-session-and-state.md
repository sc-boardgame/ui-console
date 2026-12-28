# 4. Session & state

## `GameSession` (`core/session/session.ts`)

The one stateful orchestrator; everything the frontend does goes through it. It owns:

- **The seat registry** — `addSeat(token)` resolves the token to its player by calling
  `GET /api/view` under it and reading `view.player` (tokens are opaque; the view is the only
  way to learn whose they are). Any number of seats; exactly one **active**.
- **One live `EventStream`** for the active seat. `setActiveSeat` = stop stream → fresh
  `GET /api/view` under the new token → new stream from that view's seq. Nothing cached under
  the old seat carries over except its own event log (frozen while inactive) — per-seat
  redaction makes cross-seat reuse of *any* state incorrect by construction.
- **The view cache** — `{seq, view}` plus a staleness flag. Any inserted event marks it
  stale; `view()` re-fetches only when stale (or `{fresh: true}`). This is the deliberate
  FR-3.3 decision: **no client-side event folding.** A console redraws on demand; re-fetching
  is simple, always consistent (the server's view and event feed share one redaction
  mechanism), and avoids re-implementing the engine's applier. The event stream exists for
  *narration* and *wake-ups*, not state reconstruction. (A future ui-browser phase may revisit
  this for animation purposes; that choice was explicitly deferred by the engine's own docs.)
- **Per-seat `EventLog`s** — ring buffers (default 1000) deduping by global-seq watermark.
  `submit()` inserts the POST response's events immediately (instant feedback), the SSE copies
  arrive later and dedup silently; `onEvent` fires exactly once per event, which is what the
  REPL's narration prints from. This unification is why nothing ever double-prints.
- **The chat** — one log for all held seats, `undefined` until the server has answered
  `GET /api/chat`. Read on every (re)connect, then extended by the stream's `event: chat` frames;
  `say(text)` writes as the active seat. The terminal client doesn't show it.
- **The clocks** — `clocks` and `onClocks` carry the game's time limits as the stream's `event: clocks`
  frames bring them, `undefined` in a game without any. `voteOnSeat()` and `imBack()` speak for all held
  seats. The terminal client doesn't show them.
- **Hotseat** — after each event burst (25 ms debounce), fetch `GET /api/status`; if
  `currentPlayer` names a held seat that isn't active, switch to it (with an `onNotice`) and
  emit `onTurnChange`. Turn-change detection also drives the `play` loop's wake-ups. Status
  polling is best-effort; failures are swallowed (connection trouble surfaces via the stream
  state instead).

`submit(cmd)` returns a **value**, not an exception, for rule refusals:
`{ok: true, events}` or `{ok: false, rejection}` (a thrown `RejectionError` is caught and
converted). Transport-level failures keep throwing — a 422 is a normal game outcome, a 401 is
not.

Bootstrap-required from the stream triggers a full re-bootstrap automatically (fresh view →
new stream from its seq), with a user-visible notice. `resync()` is the same path,
user-triggered.

## Testability

`GameSession` depends on structural interfaces, not concrete classes:
`ServerClientLike` (the seven methods it uses + `withSeatToken`) and an injectable
`streamFactory → EventStreamLike`. The session test suite runs entirely on fakes — bootstrap,
cache staleness, POST/SSE dedup, seat-switch log isolation, hotseat auto-switch, rejection
conversion — with no network and no timers beyond the debounce.

## `EventLog` (`core/session/eventLog.ts`)

`add(seq, event) → boolean` (false = duplicate), `list()`, `lastSeq`. Capacity-bounded by
splice. Global seq is a total order (command-log order, per the server design), so "duplicate"
is simply `seq <= lastSeq` — both insertion paths deliver in increasing order.
