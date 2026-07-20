# Quickstart — connect to a game and play

From a fresh checkout to playing a full game in the terminal. Everything below was exercised
against a live server; the outputs shown are real.

## 0. Prerequisites

- **Node ≥ 22** (native `fetch` + WebStreams — no polyfills).
- A running game server: `cd ../server && ./gradlew run` (listens on `7070`). At startup it
  prints what you need:

```
sc-board-game-server: listening on port 7070
game id: 85801a2e-…
seat token for "player1": 6tUrjc…
seat token for "player2": ze7Rjn…
admin token (X-Admin-Token): yuy4VC…
```

## 1. Install & build

```sh
npm install
npm run build        # → dist/, bin "sc-console"
```

For development, `npm run dev` (via tsx) skips the build step; substitute
`npx tsx src/main.ts` for `node dist/main.js` in everything below.

## 2. Start the REPL with both seats (hotseat)

```sh
node dist/main.js --base http://localhost:7070 --token <player1Token> --token <player2Token>
```

The console checks health, loads the catalog, resolves each token to its seat, and — because
you hold two seats on a TTY — enables **hotseat**: whenever the turn passes to a seat you hold,
the console switches to it automatically. One person can drive the whole game.

Useful first commands:

| Type | You get |
|---|---|
| `status` | `⏵ round 1 · SETUP · turn: player2 · seat: player2 · live@seq 0` |
| `board` | every placed planet: areas, units, bases, resources, order stacks, routes |
| `setup` | the 10-step Setup ladder with the current step marked |
| `help` | the full command table |

## 3. Act: the legal-commands menu

Press **Enter on an empty line** (or type `do`) when it's your turn. The console fetches
`GET /api/legal-commands` — every entry is a ready-to-POST command — and presents them as a
drill-down menu with a context banner explaining the current subtask:

```
Setup — step CHOOSE_FACTIONS
? choose a faction …
  ▸ choose faction KERRIGAN
    choose faction OVERMIND
    …
```

Pick one → a confirmation screen shows the human label plus the exact JSON that will be
posted → **Send**. Resulting events narrate immediately:

```
    3  player2 chose faction KERRIGAN
```

Commands with client-filled degrees of freedom offer an **Edit** step: payment maps
(worker → resource-card assignment), discard card sets, retreat unit lists, and the
starting-forces area assignment all have dedicated editors. Legality stays server-side — an
illegal choice comes back as a formatted rejection with its rule id, and you're back at the
menu:

```
✗ Rejected: WrongSetupStep
wrong setup step (currently PLACE_PLANETS_ROUND_1)
rule: SET_BG_020
```

## 4. Guided mode

`play` runs the whole loop for you: wait for your turn (SSE-driven), show the context + menu,
submit, repeat — until `GAME_OVER` or you back out. With hotseat on, `play` alone takes a
two-seat game from `ChooseFaction` to the winner announcement.

## 5. Watch the game

Live events stream into the REPL as one-liners as they happen (redacted per seat — the other
seat's hidden info stays hidden). Also useful:

- `events 20` — the recent tail; `events --raw` for JSON.
- `hand` — your combat/technology cards with printed values.
- `player player2` — any player's public state (their hand shows only as a count).
- `battle` — the skirmish table whenever a battle is open.
- `cat unit marine` / `cat search dragoon` — catalog lookups.
- `view --raw` — the untouched `PlayerView` JSON (it's still a curl wrapper at heart).

## 6. One-shot mode (scripting / agents)

Any subcommand skips the REPL. Machine mode via `--json`; exit codes: `0` ok, `1`
transport/HTTP error, `2` rule rejection, `3` usage error.

```sh
B="--base http://localhost:7070"
node dist/main.js status $B
node dist/main.js legal $B --token $P2            # human labels
node dist/main.js legal $B --json --token $P2     # raw command array
node dist/main.js send '{"@type":"PlaceOrder","player":"player2","type":"BUILD","planet":"braken"}' $B --token $P2
node dist/main.js events --follow --from 0 $B --token $P1   # replay + live tail
```

Drive a turn entirely from a shell — pick the first legal command and post it back verbatim:

```sh
node dist/main.js legal $B --json --token $P2 \
  | python3 -c 'import json,sys; print(json.dumps(json.load(sys.stdin)[0]))' \
  | node dist/main.js send - $B --token $P2
```

(A loop of exactly this drove the entire Setup phase — planets, bases, z-axis routes,
starting forces — into Round 1 Planning during this repo's verification.)

## 7. Provision your own game (admin)

With `--admin-token` (or `SC_ADMIN_TOKEN`) configured, `admin bootstrap` in the REPL walks
you through fresh / fresh-durable / resume provisioning, stores the returned seat tokens, and
offers to save them to the config file. Heed the printed warning: the current server keeps
`/api/view` and `/api/events` on the old game until the server process restarts — restart it,
then run `sync`.

`admin snapshot <file>` forces a durable snapshot.

## 8. Persist your connection

Inside the REPL: `connect save` writes `{baseUrl, seats, adminToken}` to
`~/.config/sc-console/config.json` (mode `0600` — tokens are secrets). Next time, plain
`sc-console` reconnects with everything in place. Environment variables (`SC_BASE`,
`SC_SEAT_TOKENS`, `SC_ADMIN_TOKEN`) override the file; flags override both.

## Troubleshooting

| Symptom | Meaning / fix |
|---|---|
| `cannot reach http://…` | Server not running — `cd ../server && ./gradlew run`. |
| `token rejected` | Stale token (each bootstrap mints new ones) — copy the current stdout tokens. |
| `⟳ fell behind — resyncing` | Normal: the SSE retention window was exceeded; the console re-bootstrapped itself. |
| `✗ Rejected: … rule: …` | The move is against the rules — the message names the rule; pick again. |
| Stuck at `Nothing to do — waiting for <other player>` | It's genuinely their turn; add their token and `hotseat on` to play both sides. |
