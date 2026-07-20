# sc-console

An interactive terminal client for the StarCraft board-game server — a user-friendly curl
wrapper you can play a whole game with. It fetches the server's *legal commands*, turns them
into drill-down menus, renders the game state as readable text, and narrates events live over
SSE. There is also a non-interactive one-shot mode for scripting and CI.

The app is split into an **isomorphic core** (`src/core/`, transport + session + formatting +
command logic, no Node-only APIs) and a **terminal frontend** (`src/tui/`). Only `tui/` is
Node-specific; Phase 2 reuses `core/` in the browser.

## Install & build

```sh
npm install
npm run build      # tsc → dist/ (bin: sc-console → dist/main.js)
npm run lint       # oxlint, silent on success
npm test           # vitest
npm run dev        # tsx src/main.ts (no build step)
```

Requires Node ≥ 22 (native `fetch` + WebStreams).

## Connecting

Start the server (`cd server && ./gradlew run`); it prints one **seat token** per player and an
**admin token** to stdout. Point the console at it and hand it your token(s):

```sh
# flags win over env vars, which win over the config file
sc-console --base http://localhost:7070 --token <seatToken> --token <seatToken2>

# or via environment
export SC_BASE=http://localhost:7070
export SC_SEAT_TOKENS=<token1>,<token2>     # comma-separated
export SC_ADMIN_TOKEN=<adminToken>
sc-console
```

Config file (either `./sc-console.json` or `~/.config/sc-console/config.json`, written `0600`):

```json
{ "baseUrl": "http://localhost:7070",
  "seats": [{ "player": "player1", "token": "…" }, { "player": "player2", "token": "…" }],
  "adminToken": "…" }
```

Run `connect save` inside the REPL to write the current connection to the config file. Tokens
are secrets — treat the file accordingly. The console also starts with **zero tokens** in
read-only mode (`status`, `meta`, `catalog` still work).

At startup it checks health, prints a banner (game id, players, round/phase), resolves each
token to its seat (`seat resolved: player1`), and — when you hold ≥ 2 seats on a TTY — turns on
**hotseat** so one person can drive the whole game (`hotseat off` to disable).

## REPL commands

Unambiguous prefixes work (`st` → `status`); every view command accepts `--raw` to dump JSON.

| Command | What it does |
|---|---|
| *(Enter on empty line)* | Your turn → open the do-menu; otherwise print the status line |
| `do` / `act` | Legal-commands drill-down menu → confirm → submit |
| `play` | Guided mode: wait for your turn, surface the menu automatically, repeat |
| `status` | round / phase / current player / seat / connection |
| `board` | Board overview (planets, units, orders, routes) |
| `planet <id>` | Planet detail (areas, resources, connectors, routes) |
| `player [leader]` | Player summary (defaults to the active seat) |
| `hand` | Your combat + technology cards |
| `battle` | The open battle (skirmishes, support, cards) |
| `setup` | Setup progress ladder + pending decisions |
| `cat <what> [query]` | Catalog browser (`unit`/`card`/`planet`/`building`/`module`/`faction`/`search`) |
| `events [n] [--raw]` | Last n formatted events (live events also stream inline) |
| `legal [--raw]` | Flat list of legal commands without entering the menu |
| `compose <Type>` | Manually build any command field-by-field (great for provoking rejections) |
| `send <json>` / `send -` | Post raw JSON verbatim (`send -` reads until a lone `.`) |
| `seat [player]` / `seat add <token>` | List/switch seats, or add + resolve a token |
| `hotseat on\|off` | Toggle auto-switching to whichever held seat is up |
| `sync` | Force a full re-bootstrap (view + event stream) |
| `view [--raw]` | Dump the current PlayerView JSON |
| `admin bootstrap` / `admin snapshot <file>` | Provision a game / trigger a durable snapshot |
| `connect [url]` / `connect save` | Show/change base URL, or persist config |
| `log file <path>` / `log off` | Append every event + sent command as JSON lines |
| `help [cmd]`, `quit` (`exit`) | Help / clean shutdown |

Editors open automatically for the degrees of freedom the server leaves open: **payment** maps
(construction/purchase), **card sets** (`DiscardCombatCards`), **unit lists** (`Retreat`), and
per-roster **area assignment** (`PlaceStartingForces`).

## One-shot (non-interactive) mode

Any subcommand skips the REPL. `--json` emits machine JSON to stdout only; otherwise output is
human-formatted. Exit codes: `0` ok · `1` transport/HTTP error · `2` rejection (422) · `3` usage.

```sh
sc-console status|meta|health|catalog
sc-console view  [--raw] [--seat <player>] [--token <t>]
sc-console legal [--raw] [--seat <player>] [--token <t>]
sc-console send '<json>' [--seat <player>]        # or '-' to read stdin to EOF
sc-console events --follow [--from <seq>] --token <t>
sc-console bootstrap --players a,b [--seed N] [--brood-war] [--journal <f>]
sc-console snapshot <file>
```

Common flags: `--base <url>`, `--token <t>` / `--seat <player>`, `--admin-token <t>`, `--json`,
`--no-color`.

### Scripting example

Pull the first legal command and submit it, all from the shell (acceptance §18.7):

```sh
sc-console legal --json --seat player1 | jq '.[0]' | sc-console send - --seat player1
```

## Layout

```
src/
  main.ts            entry: argv → config → one-shot or REPL
  core/              isomorphic: transport, sse, session, model, format, commands
  tui/               terminal frontend:
    repl.ts          interactive loop + dispatch table (§12)
    doMenu.ts        legal-commands drill-down + confirmation + editor wiring
    composeFlow.ts   confirm/submit path, manual composer, raw send
    editors.ts       payment / card-set / unit-list / area-list editors
    playLoop.ts      guided play mode
    adminCli.ts      admin bootstrap/snapshot flows
    oneShot.ts       non-interactive subcommands
    screens.ts       glue: fetch view/status → print a core screen (+ --raw)
    help.ts          help texts
    match.ts         prefix / nearest-match command resolution (unit-tested)
```

## Documentation

- [`docs/quickstart.md`](docs/quickstart.md) — from checkout to playing a game (REPL, hotseat,
  one-shot scripting, admin), with real outputs.
- [`docs/design/`](docs/design/README.md) — the as-built design reference, one chapter per
  concern: architecture & the isomorphic-core split, transport/SSE, session & state, the
  command layer, formatting & screens, the TUI, the cross-repo wire-contract drift alarm, and
  the test suite.
- [`docs/agents/tasks/implementation.md`](docs/agents/tasks/implementation.md) — the original
  Phase-1 implementation plan (superseded by `docs/design/` where they disagree).
- The wire contract this app consumes: [`server/docs/api-reference.md`](../server/docs/api-reference.md)
  and [`rulesEngine/docs/api-reference.md`](../rulesEngine/docs/api-reference.md).
