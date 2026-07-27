# 6. Formatting & screens

All of `core/format/` returns plain strings (`string[]` for screens) — no ANSI, no I/O; the
frontend colors and prints. Everything degrades instead of throwing: unknown kinds → raw JSON
fragments, missing catalog entries → raw ids.

## Event formatting (`event.ts`)

`EVENT_FORMATTERS` carries one bespoke past-tense one-liner per RedactedEvent kind — **all 115**
(pinned by an exhaustiveness test and by the ch. 8 drift alarm; iteration 5 grew this from 83
by mirroring M10.2–M11.6's 32 new kinds and revising three existing ones — `OrderRevealed`'s
new `special` article, `PlanningPhaseBegan`'s `pendingPreemptiveActionChoices` tail,
`RegroupingPhaseBegan`'s `pendingStrategyChoices` tail). `formatEvent` wraps the table
with an unknown-kind fallback (`«Kind» {json}`) and a try/catch so even a malformed known
event renders rather than crashes.

A typed `EventCardEffect` (the M11.2–M11.6 one-shot command-shaped effect data an event card's
`effects` carries) gets its own human sentence from `describeEffect` (`eventCardEffect.ts`) —
one pure `switch` over its ~27 `kind`s, shared by the `eventcards` screen below and doc 03's
resolution editor so the wording never forks. Its default arm degrades to the raw `kind` plus
whatever known numeric field is present, the same "never throw, never print nothing" contract
as `formatEvent` itself.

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
typed fields, and `rule: <RuleId>`. `REJECTION_MESSAGES` covers **all 118** rejection kinds
(both-direction exhaustiveness test + drift alarm; iteration 5 added the 22 M10.2–M11.6
Research/special-order/event-card variants), with a raw-field fallback for unknowns.
This table is the console's "explain why not" feature — the payment editor, for instance,
deliberately does *not* validate client-side because these messages are the authority.

## Id labels (`idLabels.ts`)

The one place ids become prose: `labelUnit` (`Marine #2`, or **`Marine #2 a1`** when the caller
can say which area the unit stands in), `labelOrder`
(`BUILD order[0] of player1`, special-marked), `labelRoute` (`r3 (Halcyon ↔ Vyctor V)`,
z-axis-marked), `labelResourceCard` (`Halcyon/a1 (GAS)` / `permanent #0 of player1`),
`labelCard`/`labelEventCard` (`#47 Assault`, bare `#47` on a catalog miss), `labelCost`, and
(iteration 5) `describeBattleWideBonus` — a defensive reader for `Ability.GrantsBattleWideBonus`
(the wire types it `unknown`; field names confirmed against the engine source), shared by
`event.ts`'s `BattleWideBonusGranted` and `battle.ts`'s persistent `battleWideBonus` map so the
two never drift apart on wording.

**The unit area suffix** (live defect: *"Mobilize order: transport or move unit only shows
`<unitname> #<unitnumber>` — please also show `a<areanumber>`"*). `a<N>` is the board's own house
style for an area — `board.ts`'s per-area lines (`a0  limit 2 · …`) and `labelResourceCard`'s
`Halcyon/a1` — so a unit named in a menu and the same unit read off the board agree on sight.
Two rules make it trustworthy:

* **The area comes from the unit's own state in the view**, resolved by `labels.ts`'s
  `unitAreaIndex` (`mapGet(view.state.units, id)`), never from the command. `MoveUnit`/
  `TransportUnit`/`Retreat`/`UseRecall` all carry `destAreaIndex` — where the unit is *going* —
  and printing that as if it were where the unit *is* would be worse than printing nothing.
* **It applies to every command that names a unit**, not just Mobilize: `DestroyUnit`, the whole
  skirmish family (`PairSkirmish`, `AssignSupport`, `ChooseSkirmishTarget`, `ChooseSplashCasualty`,
  …), `UseConsume`, the `unitId` drill level in `grouping.ts`, and `resolutionEditor.ts`'s
  Surprise-Assault unit rows — everywhere the user is *choosing between* units, which is exactly
  where "which Marine #3?" is the question. The board and planet screens do **not** get it: they
  already print each unit inside its own area block, so the suffix would be pure noise there.

Threading it through needed one fix of its own: `tui/context.ts`'s `labelCtx` accepted a
`PlayerView` but only ever kept the battle planet out of it, so `LabelCtx.view` — declared and
documented since iteration 5 — was always `undefined` in menus. That also silently disabled
`labelEventCardForViewer` (every event-card id in a menu rendered as the bare `event card #N`).
Populating it changes nothing about redaction: that function still branches purely on the wire
location's `@kind`.

## Screens

Each is a pure builder over `(view, catalog?)` using `viewIndex.ts`'s derived indexes
(units by planet/area, routes by planet, resource cards by planet, order stacks, event cards
by `EventCardLocation` kind, …):

- **`status.ts`** — the one-liner: `⏵ round 1 · PLANNING · turn: player1 · seat: player1 · live@seq 36`.
  Since iteration 5, `formatStatusLine`'s `extra.subFrame` appends the open sub-frame's short
  label right after `phase` when one of `BuildFrame`/`ResearchFrame`/`MobilizeFrame`/
  `BattleFrame` is nested inside it (`EXECUTION · research`) — `subFrameLabel(view)` computes
  it from the frame stack. Optional and additive: omitting it renders exactly as before.
- **`board.ts`** — per-planet blocks: order stack (owners only, bottom→top — all a face-down
  order exposes), per-area lines (unit limit, resource def + owner + depletion, unit groups
  `2×Marine(player1)`, `BASE` marker), route lines (normal + `⇅ z-axis`, transports on each),
  planets still in hand during Setup, and the `event deck · conquest` trailer. Needed no
  structural change for M11.4's area-depletion event cards — a `FULLY_DEPLETED` area whose
  `resourceCards` entry has been dropped (`CORE-BG-130`) already renders sensibly (`—` plus the
  `DEPLETED` suffix), confirmed by a fixture test rather than assumed.
- **`planet.ts`** — the board block plus printed connector sides (occupied/free), per-area
  conquest values and unit limits.
- **`player.ts`** — faction/race, conquest, worker pool (incl. per-card `working`
  assignments), a per-track building ladder (`FIRST 2 · SECOND 1 · THIRD 0` — always all three
  tracks, defaulting an absent one to 0, so "one level at a time" is visible before
  `BuildingLevelSkipped` ever explains it), a `modules: N/limit` display against
  `catalog.moduleSpaceLimit(race)` (a display, not a gate), own hand/technology-deck in full vs
  `N card(s)` for others (`handSizes`/`technologyDeckSizes`), face-up discard/play-area
  technologies, drawn-event-card counts, `ELIMINATED`. Special-order tokens placed this round
  are deliberately *not* shown — `RedactedOrder` exposes only `owner` (never `special`/`type`),
  even to the order's own owner, so a per-round tally isn't cleanly derivable without a
  client-side rulebook.
- **`hand.ts`** — own combat cards grouped Standard/Reinforcement with printed values and
  matching-unit sets, technology cards with cost/outcome, plus (since iteration 5) a
  `TechnologyOutcome.PermanentPlayAreaEffect.unlock`'s unlocked unit and destroy cost when
  present (`unlocks Archon (destroys 2× High Templar)`) — the only place a player sees why a
  tech-required unit is buildable at all.
- **`battle.ts`** — the open `BattleFrame`: step + awaited side, the skirmish table
  (pairings, support, per-side card slots, per-skirmish splash-trigger credit), and the M9
  footers off the consolidated `pending: PendingBattleDecision`. Since M9 the engine folds what
  were five separate battle cursors into one `pending` (a `SkirmishResolution` carrying the four
  concurrent facets — cancel-replacement, target choice, cloak withdrawal, end-of-Destroy-Units
  casualty — or a `Retreat`), plus `battleWideDetector` and a `triggeredSplash` queue; the screen
  renders whichever is open. A client-side honesty note: for the side you don't control, an
  unrevealed placement is blanked to `null` in the view, indistinguishable from "not placed" —
  rendered `—` with a hidden-placements note during the placement step, matching what the viewer
  is entitled to know. Iteration 5 (M11.1/M11.2) adds three more `BattleFrame` facets: a
  per-side `battleWideBonus` (`whole-battle bonus: ATTACKER +2 health` — the frame doesn't
  retain which card granted it, only the ability data, unlike the `BattleWideBonusGranted`
  event that trailed it), `mustPlayCardsFirstFaceUp` (which side, if any, must place Combat
  cards first and face-up for the rest of the battle — this *reconciles with*, and can suppress,
  the hidden-placements note above: once Advanced Reconnaissance forces the opposing side
  face-up, printing both would contradict each other), and `pendingAdaptiveDraw` (the two
  candidate ids awaiting `ChooseAdaptiveStrategyCard` — rendered as given; unlike the
  `AdaptiveStrategyCardsDrawn` *event*'s own owner-only `Optional<CardId>` candidates, this
  frame field is not owner-redacted at the bootstrap-view level today, confirmed against the
  engine source rather than assumed).
- **`setup.ts`** — the 10-step ladder with the current step marked, claimed factions, planets
  in hand, pending base decision / z-axis queue.
- **`research.ts`** (new, iteration 5) — the open `ResearchFrame`'s planet, a 3-step ladder
  (`COMBAT_CARDS`/`TECHNOLOGY`/`SPECIAL_CAPABILITY`, mirroring `setup.ts`'s ladder) with the
  current step marked, whether the order is special, `purchasedCombatDeckCards` when non-empty
  (public for every viewer — `RCH-BG-060`'s "must be announced" — not owner-gated), and the
  order-owner's purchasable technologies grouped by `techName` with cost/copy-count/outcome
  (owner-only identity; falls back to an opaque `technologyDeckSizes` count for anyone else's
  open order). Empty state: `no research order is open`.
- **`eventcards.ts`** (new, iteration 5) — your revealed cards (Step 8's decision set, with
  printed name + card text), every player's `InPlayArea` cards grouped by owner (**public** —
  this is where a Strategy card in force, and any Saboteur/Informant target, is meant to be
  visible to every opponent; do not "fix" this into an owner-only render), drawn-but-unread
  counts (`drawnEventCardCounts`, which — per the engine's own `PlayerView` doc — includes the
  viewer's own entry too, unlike `handSizes`), the event-deck size, and the viewer's active
  Strategy effects in plain words (every `strategy: true` card in the viewer's own play area,
  described via `describeEffect(EventCardDef.effects)`, never hard-coded per card name). A
  `DrawnUnread` card is hidden from *everyone*, including its own owner — it never appears here
  by name, only folded into the unread count.

- **`legalcmd.ts`** (new, iteration 5) — the `legalcmd` Overview screen: the currently legal
  commands for whatever situation the game is in. It is the one screen builder whose main input
  is **not** on `PlayerView` — `legal-commands` is a separate fetch (`GET /legal-commands`), so
  the signature threads it in as its own argument instead of reading it off `view`:
  `buildLegalCommands(legal: Command[], view: PlayerView | null, catalog: CatalogIndex): string[]`
  (`catalog` is required here, unlike every other screen builder's optional one, since an
  unresolved legal-commands listing is far less useful than the other screens' raw-id
  degradation — the TUI wiring calls `session.loadCatalog()` rather than passing a possibly-absent
  one). `view` is still threaded through for `LabelCtx.view`, needed so a `PlayEventCard`
  resolution naming another event card (`ChooseOpponentsEventCardChoice`/
  `ExecuteAnotherEventCardChoice`) never names a `DrawnUnread` card.
  No client-side rulebook: the screen only displays what the server offered, grouped by `@type`
  with a count per group (`PlaceOrder — 7`), groups ordered by game phase (reusing
  `catalogOfCommands.ts`'s `ALL_COMMAND_TYPES` declaration order rather than inventing a second
  one), individual commands rendered through `labelCommand`. `LegalCommandGenerator` can offer
  thousands of `PlayEventCard` entries alone mid-game (every held card × every candidate
  resolution × every legal 2-card pair), so — per the standing "never dump every entry, never
  silently truncate" rule — each group is capped at `resolutionEditor.ts`'s own
  `RESOLUTION_LIST_CAP` (200) and, when a group exceeds it, carries `capNoticeLine`'s exact
  wording (`showing 200 of 3,412 offered PlaceOrder commands — any legal value may be entered
  directly`) rather than a second cap/notice convention. Empty state: `no legal commands right
  now`.

Screen tests are substring assertions against four hand-written fixture views (`fixtures.ts`):
a mid-game state, a battle state, and — new in iteration 5 — a Regrouping-Step-8 state with
revealed/play-area event cards and a pending strategy-choice roster
(`sampleRegroupingView`), and a `ResearchFrame` variant of the mid-game state
(`sampleResearchView`). The fixtures double as living documentation of the `PlayerView` shape.
`legalcmd.test.ts` is colocated separately (mirroring `event.test.ts`/`rejection.test.ts`'s
per-module test files rather than `screens.test.ts`'s shared one) since its main input, a
`Command[]`, isn't one of the fixture views.
