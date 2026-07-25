# 6. Formatting & screens

All of `core/format/` returns plain strings (`string[]` for screens) — no ANSI, no I/O; the
frontend colors and prints. Everything degrades instead of throwing: unknown kinds → raw JSON
fragments, missing catalog entries → raw ids.

## Event formatting (`event.ts`)

`EVENT_FORMATTERS` carries one bespoke past-tense one-liner per RedactedEvent kind — **all 83**
(pinned by an exhaustiveness test and by the ch. 8 drift alarm). `formatEvent` wraps the table
with an unknown-kind fallback (`«Kind» {json}`) and a try/catch so even a malformed known
event renders rather than crashes.

The load-bearing rule is **redaction awareness**: any formatter reading an owner-only field
branches on the field's *presence/emptiness*, never on comparing viewer to owner. The wire
already encodes visibility — `StartingHandDrawn` arrives with a full `hand` for its owner and
an empty one for everyone else, a placed combat card's `card` is `null` for the opponent, an
`EventCardDrawn` identity is hidden from *everyone*. So:

| Situation | Rendered |
|---|---|
| own `StartingHandDrawn` | `you drew your starting hand: #85 …, #86 …` |
| other's | `player2 drew their starting hand` |
| own `StandardCardPlaced` | `you placed #47 Assault on skirmish 0` |
| other's | `player2 placed a face-down standard card on skirmish 0` |
| `OrderPlaced` (always) | `player2 placed a face-down order on Braken` — the type is hidden from everyone, including the owner; never guessed |

A shared `who(ctx, player)` helper renders `you` for the viewer; all pronouns are they/their.

## Rejection formatting (`rejection.ts`)

`formatRejection` returns the three-line block the REPL prints on any `422`:
headline (`✗ Rejected: WrongSetupStep`), one bespoke explanation sentence using the variant's
typed fields, and `rule: <RuleId>`. `REJECTION_MESSAGES` covers **all 94** rejection kinds
(both-direction exhaustiveness test + drift alarm), with a raw-field fallback for unknowns.
This table is the console's "explain why not" feature — the payment editor, for instance,
deliberately does *not* validate client-side because these messages are the authority.

## Id labels (`idLabels.ts`)

The one place ids become prose: `labelUnit` (`Marine #2`), `labelOrder`
(`BUILD order[0] of player1`, special-marked), `labelRoute` (`r3 (Halcyon ↔ Vyctor V)`,
z-axis-marked), `labelResourceCard` (`Halcyon/a1 (GAS)` / `permanent #0 of player1`),
`labelCard`/`labelEventCard` (`#47 Assault`, bare `#47` on a catalog miss), `labelCost`.

## Screens

Each is a pure builder over `(view, catalog?)` using `viewIndex.ts`'s derived indexes
(units by planet/area, routes by planet, resource cards by planet, order stacks, …):

- **`status.ts`** — the one-liner: `⏵ round 1 · PLANNING · turn: player1 · seat: player1 · live@seq 36`.
- **`board.ts`** — per-planet blocks: order stack (owners only, bottom→top — all a face-down
  order exposes), per-area lines (unit limit, resource def + owner + depletion, unit groups
  `2×Marine(player1)`, `BASE` marker), route lines (normal + `⇅ z-axis`, transports on each),
  planets still in hand during Setup, and the `event deck · conquest` trailer.
- **`planet.ts`** — the board block plus printed connector sides (occupied/free), per-area
  conquest values and unit limits.
- **`player.ts`** — faction/race, conquest, worker pool (incl. per-card `working`
  assignments), building levels, module counts, own hand in full vs `hand: N cards` for
  others (`handSizes`), face-up discard/technologies, drawn-event-card counts, `ELIMINATED`.
- **`hand.ts`** — own combat cards grouped Standard/Reinforcement with printed values and
  matching-unit sets, technology cards with cost/outcome.
- **`battle.ts`** — the open `BattleFrame`: step + awaited side, the skirmish table
  (pairings, support, per-side card slots, per-skirmish splash-trigger credit), and the M9
  footers off the consolidated `pending: PendingBattleDecision`. Since M9 the engine folds what
  were five separate battle cursors into one `pending` (a `SkirmishResolution` carrying the four
  concurrent facets — cancel-replacement, target choice, cloak withdrawal, end-of-Destroy-Units
  casualty — or a `Retreat`), plus `battleWideDetector` and a `triggeredSplash` queue; the screen
  renders whichever is open. A client-side honesty note: for the side you don't control, an
  unrevealed placement is blanked to `null` in the view, indistinguishable from "not placed" —
  rendered `—` with a hidden-placements note during the placement step, matching what the viewer
  is entitled to know.
- **`setup.ts`** — the 10-step ladder with the current step marked, claimed factions, planets
  in hand, pending base decision / z-axis queue.

Screen tests are substring assertions against two hand-written fixture views
(`fixtures.ts`: a mid-game state and a battle state) — the fixtures double as living
documentation of the `PlayerView` shape.
