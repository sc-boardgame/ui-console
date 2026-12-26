# sc-console

[![CI](https://github.com/sc-boardgame/ui-console/actions/workflows/ci.yml/badge.svg)](https://github.com/sc-boardgame/ui-console/actions/workflows/ci.yml)
[![CodeQL](https://github.com/sc-boardgame/ui-console/actions/workflows/codeql.yml/badge.svg)](https://github.com/sc-boardgame/ui-console/security/code-scanning)
[![OpenSSF Scorecard](https://api.scorecard.dev/projects/github.com/sc-boardgame/ui-console/badge)](https://scorecard.dev/viewer/?uri=github.com/sc-boardgame/ui-console)
[![Security Rating](https://sonarcloud.io/api/project_badges/measure?project=sc-boardgame_ui-console&metric=security_rating)](https://sonarcloud.io/summary/overall?id=sc-boardgame_ui-console)
[![License](https://img.shields.io/badge/license-AGPL--3.0-blue)](LICENSE)

An interactive terminal client for the [StarCraft board-game server](https://github.com/sc-boardgame/server) — a friendly
`curl` wrapper you can play a whole game with.

## What it solves

The server speaks JSON over HTTP and SSE. That's fine for a program and miserable for a human:
you'd have to know the shape of every command, hand-build its JSON, and read raw event frames to
follow the game. `sc-console` closes that gap:

- Fetches the server's **legal commands** and turns them into drill-down menus — you pick, it
  builds the JSON. Editors open automatically for the parts the server leaves open (payments,
  card sets, unit lists, area assignment).
- Renders game state as readable text: board, planets, players, hand, battle, Setup progress.
- Narrates events live over SSE, with reconnect/resume.
- Holds several seats at once and **hotseats** between them, so one person can drive a whole game.
- Has a non-interactive one-shot mode for scripting and CI.

The code splits into an **isomorphic core** (`src/core/` — transport, session, formatting, command
logic, no Node-only APIs) and a **terminal frontend** (`src/tui/`). That split is why
[`ui-browser`](https://github.com/sc-boardgame/ui-browser) can consume the same core in the browser.

## Quickstart

Requires **Node ≥ 22** (native `fetch` + WebStreams).

```sh
npm install
npm run build      # tsc → dist/ (bin: sc-console → dist/main.js)
npm test           # vitest
npm run dev        # tsx src/main.ts — no build step
```

Start a server (`cd ../server && ./gradlew run`); it prints a **seat token** per player and an
**admin token**. Hand them to the console:

```sh
node dist/main.js --base http://localhost:7070 --token <seatToken1> --token <seatToken2>
```

It checks health, prints a banner, resolves each token to its seat, and — holding two seats on a
TTY — turns on hotseat. Then: press **Enter** on an empty line to act when it's your turn, `board`
to see the map, `play` for guided mode, `help` for everything else.

Connection settings also come from env vars (`SC_BASE`, `SC_SEAT_TOKENS`, `SC_ADMIN_TOKEN`) or a
config file (`./sc-console.json` or `~/.config/sc-console/config.json`); flags win over env, env
wins over the file. Run `connect save` in the REPL to write the current connection out. Tokens are
secrets — the file is written `0600`. With zero tokens the console still starts in read-only mode.

Any subcommand skips the REPL entirely:

```sh
sc-console legal --json --seat player1 | jq '.[0]' | sc-console send - --seat player1
```

## Docs

- [`docs/quickstart.md`](docs/quickstart.md) — checkout to playing a game, with real outputs:
  the REPL, hotseat, the full command table, one-shot scripting, and admin flows.
- [`docs/design/`](docs/design/README.md) — the as-built design reference, one chapter per
  concern (architecture, transport/SSE, session & state, commands, formatting, TUI, drift alarm,
  tests).
- The wire contract this app consumes:
  [`server/docs/api-reference.md`](https://github.com/sc-boardgame/server/blob/HEAD/docs/api-reference.md) and
  [`rulesEngine/docs/api-reference.md`](https://github.com/sc-boardgame/rulesEngine/blob/HEAD/docs/api-reference.md).

## Releasing

This repo is never released on its own; it ships inside `ui-browser`, which pins it through
`.console-ref`. Renovate keeps `.engine-ref` current through `fix(deps)` PRs. If that PR is red,
the engine's wire contract changed, and this repo needs a fix before `ui-browser` can take it. See
[the cross-repo release
guide](https://github.com/sc-boardgame/manager/blob/master/docs/releasing.md).

## License

[AGPL-3.0-or-later](LICENSE). Unofficial fan project, not affiliated with Blizzard
Entertainment or Fantasy Flight Games; see [NOTICE](NOTICE).
