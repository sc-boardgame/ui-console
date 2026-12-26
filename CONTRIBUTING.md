# Contributing

Read [`README.md`](README.md) and [`docs/`](docs). Wire types are checked against the engine's wire manifest at the revision pinned in [`.engine-ref`](.engine-ref).

Node.js 22.

```sh
npm ci
npm run lint
npm run build
npm test
```

- Open an issue first for larger changes.
- PR titles follow [Conventional Commits](https://www.conventionalcommits.org/) (`fix:`, `feat:`, ...); PRs are squash-merged.
- Logic changes need tests.
- No artwork, card scans or rulebook pages from the published game.

Contributions are licensed under the [AGPL-3.0-or-later](LICENSE).
