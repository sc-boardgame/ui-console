# 3. Transport & SSE

## `ServerClient` (`core/transport/http.ts`)

One class, one method per server endpoint, constructed with
`{baseUrl, seatToken?, adminToken?, fetchImpl?}` (`fetchImpl` injectable for tests;
`withSeatToken(token)` derives a per-seat client sharing everything else — how the session
maintains one client per seat).

| Method | Endpoint | Notes |
|---|---|---|
| `getHealth()` | `GET /api/health` | fail-fast reachability probe |
| `getMeta()` / `getStatus()` / `getCatalog()` | public reads | catalog check skips `apiVersion` (it carries `schemaVersion`) |
| `getView()` | `GET /api/view` | returns `{seq, view}` — the seq is the SSE resume point |
| `getLegalCommands()` | `GET /api/legal-commands` | ready-to-POST `Command[]` |
| `postCommand(cmd)` | `POST /api/commands` | `200` → `SeqEvent[]`; `422` → throws `RejectionError` |
| `adminBootstrap(body)` / `adminSnapshot(file)` | `POST /admin/*` | `X-Admin-Token` header |
| `getChat(after?)` / `postChat(text)` | `GET` / `POST /api/chat` | in-game chat; `404` on a server without it |
| `voteOnSeat(choice, provider?)` / `imBack()` | `POST /api/clocks/vote`, `/back` | turn timer: vote on a seat whose player is gone, or say that you are there |
| `answerForfeit(player, accept)` | `POST /api/clocks/forfeit/vote` | say whether an AI that asks for it may give up |
| `openEventStream(lastEventId?)` | `GET /api/events` | returns `{status, body, cancel}`; sets `Last-Event-ID` request header |

Every JSON response is checked for `apiVersion === 1` (mismatch → `ApiVersionError`, treated
as fatal by the frontend). Non-2xx statuses map to typed errors
(`errors.ts`): `401 → AuthError`, `403 → ForbiddenError`, `400 → BadRequestError` (body
attached), `422 → RejectionError` (parsed `rejection` attached), anything else →
`HttpStatusError`; a network-level `fetch` failure → `ServerUnreachableError` whose message
names the base URL and hints the server may not be running. The seat/viewpoint is **always**
the bearer token, matching the server's auth model — there is no seat parameter anywhere.

## SSE parser (`core/sse/parser.ts`)

A pure, incremental parser: `feed(chunk) → SseFrame[]` with
`SseFrame = {id?, event?, data}`. Implements the SSE subset the server emits — `id:`/`event:`/
`data:` fields (multi-`data:` joins with `\n`), comment lines, blank-line dispatch (only when
data was seen), one optional space stripped after the colon — and is robust where it matters:
frames split across chunk boundaries mid-line or mid-UTF-8-character (`TextDecoder` in
streaming mode), CRLF/CR/LF all accepted, garbage lines ignored. A subtle bug class was found
and fixed during construction: a lone `\r` terminator sitting exactly at a chunk boundary must
dispatch its line immediately (line *content* never depends on whether the terminator turns
out to be `\r` or `\r\n` — only the next line's start does). 15 dedicated tests.

## `EventStream` (`core/sse/stream.ts`)

The reconnect state machine over `openEventStream` + `SseParser`. We do **not** use
`EventSource`: the resume watermark must be sent as a `Last-Event-ID` *request header* on the
first connect (resuming from `GET /api/view`'s seq), which `EventSource` cannot do.

States: `idle → connecting → live ⇄ reconnecting`, terminal `bootstrapRequired` / `stopped`.

- **Delivery:** each frame's `data` parses as `{apiVersion, seq, event}`; deliveries with
  `seq <= lastSeq` are skipped (belt-and-braces dedup at the boundary), `lastSeq` advances,
  `onEvent(seq, event)` fires.
- **Reconnect:** on stream end or network error, back off
  (0.5s → 1 → 2 → 4 → 8 → capped 15s, injectable `sleep` for tests) and reconnect with
  `Last-Event-ID: lastSeq` — the server backfills the gap, so resume is gap-free and dup-free.
  The backoff index resets after any successful frame.
- **`bootstrap-required`:** the server's too-far-behind control frame stops the stream
  entirely (no auto-reconnect) and surfaces `onBootstrapRequired(watermark)` — the session
  must re-fetch `/api/view` and start a *new* stream from that view's own seq (never from the
  control frame's watermark, which is only a lower bound).
- **Auth failures stop the stream** (`AuthError`/`ForbiddenError` → `stopped`): retrying a bad
  token forever is noise, and the frontend surfaces it once.
- **Idle watchdog:** every `read()` is raced against `idleTimeoutMs` (default 60s, `0` disables).
  A connection that delivers no bytes for that long is presumed dead — aborted, then reconnected
  through the ordinary `Last-Event-ID` path above.

### Why a silent socket needs a watchdog at all

Every other transition in the state machine is driven by the body stream *ending* or *erroring*.
That covers every way a connection closes politely and none of the ways it dies quietly — and the
quiet ones are the normal case on a phone: a backgrounded tab whose sockets the OS tore down, a
carrier NAT or proxy reaping a connection that has carried no bytes for a minute, a Wi-Fi →
cellular handover. In each, `reader.read()` simply never settles again: no `done`, no error. Without
the watchdog the loop parks there forever, `state` stays `live`, and the client is frozen while
reporting itself healthy — no events, and (in a consumer like `ui-browser`, whose view and
legal-command refreshes are both driven by the event seq advancing) no state updates of any kind
until the page is reloaded by hand.

The window measures **bytes, not events**, so any traffic resets it — and that is what makes it a
liveness signal rather than an activity one. The server writes a keepalive comment every 15s an idle
connection has nothing to send (`SseChannel.DEFAULT_KEEPALIVE_MILLIS`), so the 60s default is "three
keepalives missed", not "the player thought for a minute". A comment carries no `id:`/`data:`, so it
resets the timer without producing an event or disturbing `Last-Event-ID`.

Against a server old enough not to send them the timer sees only real deliveries, so a quiet game
reconnects about once per window. That is graceful degradation rather than a second mode to reason
about: the reconnect resumes from `Last-Event-ID`, backfills nothing and loses nothing.

## Interplay with `POST /api/commands`

The POST response body carries the submitter's own redacted events; the same events arrive on
the SSE feed. Both paths insert into the same per-seat `EventLog` (ch. 4) which dedups by seq
watermark — so the submitter sees results instantly, the narration pipeline stays single, and
nothing prints twice.
