# StarCraft: The Board Game terminal client

[![CI](https://github.com/sc-boardgame/ui-console/actions/workflows/ci.yml/badge.svg)](https://github.com/sc-boardgame/ui-console/actions/workflows/ci.yml)
[![CodeQL](https://github.com/sc-boardgame/ui-console/actions/workflows/codeql.yml/badge.svg)](https://github.com/sc-boardgame/ui-console/security/code-scanning)
[![OpenSSF Scorecard](https://api.scorecard.dev/projects/github.com/sc-boardgame/ui-console/badge)](https://scorecard.dev/viewer/?uri=github.com/sc-boardgame/ui-console)
[![Security Rating](https://sonarcloud.io/api/project_badges/measure?project=sc-boardgame_ui-console&metric=security_rating)](https://sonarcloud.io/summary/overall?id=sc-boardgame_ui-console)
[![License](https://img.shields.io/badge/license-AGPL--3.0-blue)](LICENSE)

Play a digital version of *StarCraft: The Board Game* and its *Brood War* expansion in your
terminal. `sc-console` connects to a [`server`](https://github.com/sc-boardgame/server), shows the
game as text and offers your legal moves as menus.

- See the board, players, your hand and battles, and follow events live.
- Pick moves from menus. You never write JSON by hand.
- Hold several seats at once and switch between them, so one person can play a whole game.
- Use single commands with JSON output in scripts.

The code in `src/core/` runs in Node.js and in browsers, and
[`ui-browser`](https://github.com/sc-boardgame/ui-browser) uses it too. The terminal part is in
`src/tui/`.

The project is split into [`rulesEngine`](https://github.com/sc-boardgame/rulesEngine) (the
rules), [`server`](https://github.com/sc-boardgame/server) (runs one game),
[`ui-browser`](https://github.com/sc-boardgame/ui-browser) and
[`ui-console`](https://github.com/sc-boardgame/ui-console) (the clients) and
[`ai`](https://github.com/sc-boardgame/ai) (computer players).

## Getting started

You need Node.js 22 or newer and a running [`server`](https://github.com/sc-boardgame/server), which
prints a token for each player when it starts.

```sh
git clone https://github.com/sc-boardgame/ui-console
cd ui-console
npm install
npm run build
node dist/main.js --base http://localhost:7070 --token <token1> --token <token2>
```

Press Enter on an empty line to make a move when it's your turn. `board` shows the map, `play` guides
you through the game, and `help` lists all commands.

`connect save` stores the connection for next time. You can also set `SC_BASE` and `SC_SEAT_TOKENS`.
Tokens give access to a seat, so keep them secret.

### Scripting

Any command after the options runs once and exits:

```sh
export SC_BASE=http://localhost:7070 SC_SEAT_TOKENS=<token1>
node dist/main.js legal --json | jq '.[0]' | node dist/main.js send -
```

## Development

```sh
npm run dev             # run from source, without a build
npm run lint
npm test
```

Some tests compare this client with the rules engine and need a checkout of
[`rulesEngine`](https://github.com/sc-boardgame/rulesEngine) next to this one, at the version in
[`.engine-ref`](.engine-ref).

## Documentation

- [`docs/quickstart.md`](docs/quickstart.md): from checkout to playing, with all commands.
- [`docs/design/`](docs/design/README.md): how the client works, chapter by chapter.
- The [server API](https://github.com/sc-boardgame/server/blob/HEAD/docs/api-reference.md) and the
  [engine's data](https://github.com/sc-boardgame/rulesEngine/blob/HEAD/docs/api-reference.md) this
  client uses.

## Contributing

Bug reports and pull requests are welcome; start with [CONTRIBUTING.md](CONTRIBUTING.md). Report
security problems privately, as described in [SECURITY.md](SECURITY.md).

## License

[AGPL-3.0-or-later](LICENSE). This is an unofficial fan project, not affiliated with Blizzard
Entertainment or Fantasy Flight Games. Game artwork, card text and rules belong to their owners
and are not covered by the license; see [NOTICE](NOTICE).
