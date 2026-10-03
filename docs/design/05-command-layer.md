# 5. The command layer

The heart of the "user-friendly curl wrapper": turning the server's `legal-commands` array
into navigable menus, and the chosen command back into exactly the JSON the server's strict
decoder accepts.

## `COMMAND_SPECS` (`core/commands/catalogOfCommands.ts`)

One record per `@type` — all 66 commands (the base game, M9's combat abilities/keywords, and
iteration 5's M10.2–M10.5/M11.1–M11.6 catch-up) — carrying: `phase` (which game context it
belongs to), `summary` (menu label), `fields` (ordered `FieldSpec`s: name + kind +
optionality + prompt metadata), `groupBy` (the drill-down key order), `editable` (which
client-filled aspects it has: `payment`, `cardSet`, `unitList`, `areaList`). This table is the
single source read by grouping, labels, the serializer, and the composer; a test pins it to
exactly the 66-command roster, and the cross-repo drift alarm (ch. 8) pins the roster *and
field lists* to the engine's actual sealed hierarchy. The M9 additions (`UseStartOfBattleAbility`
— the one carrying an editable `payment` — plus `UseConsume`, `PassStartOfBattleAbilities`,
`WithdrawCloakedUnit`, `DeclineCloakWithdrawal`, `ChooseEndOfDestroyUnitsCasualty`, `UseRecall`,
`ChooseSplashCasualty`) needed no new editable aspect: every one except the payment reuses the
existing single-target-leaf pattern, so they became menu leaves with zero new editor machinery.
M10.1 added no new command but grew an existing one: `BuildUnit` gained a trailing `destroys`
(`unitIdList`) field — the friendly units a tech-required unit's build destroys as its extra cost.
The engine's `legalCommands` pre-fills a canonical `destroys` set (empty for an ordinary unit), so
the console carries it verbatim: it's a serialized field but deliberately *not* `editable` and not
a `groupBy` key.

**Iteration 5 (the wire-mirror catch-up, `docs/agents/tasks/iteration5/01-wire-contract-catchup.md`)**
added the 17 new `@type`s from engine M10.2–M10.5 (Research order sub-steps, `PurchaseTechnology`,
`ChooseSpecialResearchCapability`) and M11.1–M11.6 (battle-modifier and Strategy-family Event
cards, Planning-phase/pre-execution Event cards), and changed the field lists of 7 existing ones —
`PlaceOrder`/`BuildWorkers`/`BuildTransport`/`BuildUnit`/`BuildBase`/`PurchaseBuildingOrModule`
each gained a trailing `special`/`useSpecialDiscount` boolean (M10.4, carried verbatim from the
`legal-commands` offer, never client-decided), and `PlayEventCard` was reshaped from a single
`card: EventCardId` to `cards: EventCardId[]` + `resolutions: MapEntry<EventCardId,
EventCardResolution>[]` (M11.2–M11.6, breaking — every `cmd.card` reference on that command broke
at compile time, deliberately). This stream declared the roster, the field shapes, and
placeholder specs/formatters/messages only — no new `editable` aspect, no grouping refinement, no
combinatorial-collapse design for `PlayEventCard`'s cross product of held cards × resolutions
(that is a follow-on stream's job; see `08-drift-alarm.md`'s closing paragraph for the exact
before/after roster counts).

**Iteration 5 Stream 2** (`docs/agents/tasks/iteration5/02-research-modules-buildings-special-orders.md`)
turned Stream 1's Research/special-order placeholders into the real specs: a new `phase: 'research'`
(a Research order's sub-step commands are no more "build" than a Mobilize order's are), and —

- `DrawResearchCombatCards` / `PassResearchStep`: `order` only, `groupBy: []` — a Research order's
  own `ResearchFrame` is one-per-player, so there's never more than one candidate to drill through.
- `PurchaseTechnology`: `order`, `techName`, `payment`; `editable: ['payment']`, `groupBy:
  ['techName']`. `techName` names a *design* on the wire, not an id (buying it buys every copy in
  the player's `technologyDeck`, `RCH-BG-050`) — no `FieldSpec.kind` fits exactly, so it's `'enum'`
  with `suggestFrom: 'catalog'` and no closed `enumValues`, the same catalog-driven-open-enum
  convention as `BuildUnit.unit` (see "Deviations from the plan" below) — extended into the
  `enumValues` roster test as a second named exception rather than a blanket skip.
- `ChooseSpecialResearchCapability`: `order`, `choice` (`DRAW_EVENT_CARD` / `TECH_CARD_TO_HAND`),
  `groupBy: ['choice']`.
- `PlaceOrder.groupBy` gained `special` as a genuine drill level — `['type', 'special', 'planet']`
  — because unlike the five build commands' trailing `useSpecialDiscount` (still carried verbatim,
  still absent from both `editable` and `groupBy`), `special` is a real choice between whichever
  ordinary/special candidates `legal-commands` offers for a type+planet; grouping's usual
  single-value elision means it never surfaces an extra menu level when only one is on offer.

**Iteration 5 Stream 3** (`docs/agents/tasks/iteration5/03-event-card-effects.md`) turned the 13
M11 Event-card placeholders into real specs and reshaped `PlayEventCard`. The 13 are ordinary —
small parameter spaces, existing machinery, no new mechanism — with three notes:

- **A phase correction.** Stream 1 filed `UseIndustrialStrategy`/`UseProgressiveStrategy`/
  `UseSpecializedStrategy`/`DeclineStrategyChoice` under `combat`. The engine's
  `legalUse*Strategy`/`legalDeclineStrategyChoice` all gate on
  `Frame.RegroupingFrame.pendingStrategyChoices` — the Regrouping-phase-open cascade — so they are
  `regrouping`. Adaptive Strategy's two commands really are combat (they gate on a `BattleFrame`).
  Code over docs, as everywhere else in this iteration.
- **`groupBy` is empty wherever the engine can only ever offer one candidate.**
  `EventCardTurnQuery.activeStrategyCard`/`heldInPlayAreaCardWithEffect` yield at most one card, so
  `card` is never a real drill level on the Strategy or Double Time commands;
  `ChooseAdaptiveStrategyCard` drills only by `chosen` (both candidates come from one
  `pendingAdaptiveDraw`). The two bonus-order grants (`UsePreemptiveAction`/`UseUnexpectedAction`)
  enumerate the same `(type, special, planet)` space `PlaceOrder` does and drill the same way.
- **`UseSpecializedStrategy` reuses the `cardSet` aspect but not its choice builder.**
  `cardSetChoices` reads `player.hand`, which is right for `DiscardCombatCards` and wrong here:
  Specialized Strategy recovers from the player's own **discard pile or combat-card draw pile**. A
  sibling builder, `recoverableCardChoices`, rather than one builder parameterised into ambiguity;
  the editor picks between them on `@type`. Rows are labeled with their source (`· discard` /
  `· draw pile`) so a player recovering from the draw pile can see he is looking at his own hidden
  information — and the builder branches on `combatCardDrawPile` being *empty* (which is how the
  wire redacts it for other seats), never on comparing the viewer to the owner.

`labelCommand` picked up matching real labels (a quoted, cost-annotated `purchase technology
"Siege Tech" (paying 2 mineral 1 gas)`, the two capability phrases spelled out, `special` named on
`PlaceOrder`, and a ` (−1 resource, special order discount)` suffix distinguishing the
`useSpecialDiscount` sibling leaves). `paymentEditor.ts`'s `buildCostOf` grew two more cases —
`PurchaseTechnology` (a single catalog lookup by `techName` against `catalog.raw.cards`, since
every copy of a design shares one printed cost) and `UseIndustrialStrategy` (Stream 3's command,
but its cost hint lives here: read from `EventCardDef.effects`' `OffersConquestPointForResourceCostAtRegroupingOpen.cost`,
never a hard-coded literal) — plus a new `costHintLine(cost, useSpecialDiscount)` that renders the
special-order discount as an either-or (`need 2 mineral 1 gas, or 1 of either less (special
discount)`) rather than guessing which resource the player will drop; the hint is a hint, the
server's `IncorrectResourcePayment` remains the authority. `composer.ts`'s `suggestionsFor` special-
cases two field *names* (not kinds) ahead of the normal `kind` switch: `techName` sources
candidates from the viewer's own `technologyDeck` via `catalog.techNamesInDeck` (owner-only in the
view, so it's empty for any other seat — no redaction leak), and `choice` annotates
`TECH_CARD_TO_HAND` with its precondition. No new editable aspect, no new editor — every one of
these commands' parameter spaces was already a small enumerable the existing machinery handles.

## Grouping (`core/commands/grouping.ts`)

`buildMenuTree(commands, ctx) → MenuNode[]` — pure, lazy, unit-tested. Level 1 groups by
`@type` (skipped when only one type is on offer); within a type it refines along
`spec.groupBy`, one field per level, showing the *distinct values* of that field among the
remaining candidates (labeled via the catalog — planet printed names, unit labels, order
labels). A level with one distinct value is skipped silently; one remaining command (or
exhausted groupBy) yields leaves labeled by `labelCommand`. `children()` is a thunk — trees
over hundreds of legal commands (late-game move/build spaces) never materialize unvisited
branches.

**Combinatorial collapse.** For commands whose legal space the engine enumerates as a list
field's combinations — `PlaceStartingForces` (440 unit-area assignments for a 5-unit roster,
live-measured), `Retreat` unit subsets, `DiscardCombatCards` card subsets — listing leaves
would flood the menu. When more than one command survives the drill-down and the spec's
`editable` includes a list aspect (`areaList`/`unitList`/`cardSet`), grouping emits **one**
representative leaf (`place starting forces — 220 legal arrangements (opens editor)`,
`collapsedCount` set); selecting it opens the matching editor *first* (the editor is the
selection step), then the normal confirmation. Backing out of the editor backs out of the
leaf. `PlaceStartingForces.groupBy = ['transportRoute']` keeps the route a drill level, so
the live 440 became two route groups × one editor leaf. `Retreat.groupBy = ['route',
'destAreaIndex']` follows the identical shape (07-live-defects.md §B3, "retreat offers areas but
never asks which planet"): `route` (`Optional<RouteId>` — absent means "same planet", present
means "across that route") is a real command field that used to sit outside `groupBy` entirely, so
two different planets' "area 1" looked identical and picking wrong was irreversible. `route` goes
first (the user thinks "which planet, then where on it"); the single-value elision above means a
retreat with no cross-route option still shows only areas, exactly as before.

**A type with exactly one candidate is hoisted to a top-level leaf** rather than wrapped in a
one-child group — `decline event cards (1)` → enter → `decline event cards` was two keystrokes for
no information. This matters most for `DeclineEventCards`, which must stay *visible* beside the
collapsed `PlayEventCard` leaves: it is refused (`EndDrawsNearCardMustBePlayedFirst`) exactly when
a user needs to see why it is missing.

### `PlayEventCard` — the cross product (iteration 5 Stream 3)

`LegalCommandGenerator.legalPlayEventCards` offers every held revealed card × **every candidate
`EventCardResolution` for it** (× every legal 2-card pair once Versatile Strategy raises
`eventCardExecutionLimit`). `relocateUnitsChoices` alone enumerates every unit subset of a source
area × every friendly-or-empty area in the galaxy; `gainUnitsChoices` every printed OR-branch ×
every friendly-or-empty area. The measured expectation is **thousands of entries sharing one
`@type`** in a single mid-game response. Three extensions to the machinery above, no fork of it:

1. **A list-valued group key.** `PlayEventCard.groupBy = ['cards']`, and `cards` is a *set* on the
   wire. `grouping.ts` therefore keys a level by `FieldSpec.kind`, not always by `idKey`: for
   `eventCardIdList` the key is `[...cards].sort().join('+')` (`"12"`, `"12+37"`), so `[37, 12]`
   and `[12, 37]` are one drill choice rather than two. `labelFieldValue` renders the same value
   as `#12 Stalling Tactic + #37 Rich Vein`. The user picks **which card(s) to execute** first —
   the decision he actually thinks in — and only then meets an editor for *where/which*.
2. **Collapse on a nested sealed union — but only for the designs that are a cross product.**
   `eventCardResolution` joins `areaList`/`unitList`/`cardSet` in the collapsible set. Same
   mechanics, different key shape: everything below the `cards` level becomes ONE representative
   leaf with `collapsedCount`, and the editor is the selection step. The collapsed label stays
   honest about what it stands for: `execute #21 Reinforcements — 84 legal placements (opens
   editor)`, with the noun taken from the representative resolution's own `@kind`.

   The other three aspects are one shape per command TYPE; this one is not. `EventCardResolution`
   is a sealed union, so the resolution's shape is a property of the **card**, and `spec.editable`
   alone is the wrong thing to decide on. `grouping.ts`'s `collapseIsAnEditor` therefore asks
   `needsResolutionEditor(def)` — **form or pick**:

   * a **form** has two or more independently chosen components, so the engine's candidates really
     are a cross product: `GainUnitsChoice` (printed option × planet × area),
     `RelocateUnitsChoice` (unit subset × destination), the two purchase variants (upgrade/tech ×
     payment), `SwapZAxisRouteEndpointsChoice`, and the set/map-valued ones (a multi-area
     `DepleteAreasChoice`, `GainTransportsChoice`, `RelocateTransportsChoice`). These collapse.
   * a **pick** has one component, so each candidate is already a complete answer with a good
     `describeResolution` label: a single-area `DepleteAreasChoice`, `UndepleteAreaChoice`,
     `ChooseRouteChoice`, `ChooseOpponentsEventCardChoice`, The End Draws Near's branches. These
     become one ordinary leaf per offered command — the drill-down menu IS their editor.

   A card whose design needs no resolution at all contributes exactly one command, so it stays a
   plain leaf either way — the common case. A `cards` group naming **two** cards always collapses:
   two cards' resolutions multiply by construction.

   *This distinction was a live defect, not a design from the start.* Refinery Bombardement
   (`DepleteAreas(maxAreas: 1, optional: false)`) put eight commands in its bucket, the type-level
   flag collapsed them into `8 legal area choices (opens editor)`, and the editor then re-derived
   the same eight areas the menu had just hidden. The count was honest and the noun was right; the
   *editor* had no reason to exist. Pinned by `commands/eventCardCollapse.test.ts`, whose fixtures
   are the engine's own `catalog.golden.json` rows (and are diffed against that file).
3. **Laziness, as a mitigation rather than an optimisation.** `bucket()` now makes a single
   counting pass — distinct keys, counts, and one representative value each — and returns the
   per-bucket candidate array behind a memoised thunk. Nothing in the grouping pass ever reads a
   candidate's `resolutions`; the nested union is inspected exactly once, on the one representative
   of the one branch the user opened, to name the space. Unit tests assert both numbers (one
   `cards` read per command, zero `resolutions` reads over a 3000-entry corpus) because a
   regression here is invisible in the output and fatal in the terminal.

## Strict serialization (`core/commands/serialize.ts`)

The server's inbound decoder rejects a missing field, an *extra* field, or an unknown `@type`
with `400`. `toWireJson(cmd)` therefore emits **exactly**
`['@type', 'player', ...spec.fields]` — values verbatim, `null` for absent optionals, a thrown
error for absent required fields — and a property test asserts that exact key set for every
spec against synthetic commands, alongside golden tests replicating the server api-reference's
own example payloads (including the nested `@kind`-tagged `Upgrade` and `{key, value}[]`
payment map of `PurchaseBuildingOrModule`).

## Editors — the non-enumerated degrees of freedom

`legal-commands` offers *one canonical payment per candidate, not the whole payment space*
(and similarly representative shapes for card sets, retreat unit lists, and starting-forces
area assignments). The console lets the user deviate, keeping legality server-side:

- **`paymentEditor.ts`** — pure state over `Map<idKey, amount>` seeded from the canonical
  suggestion; `buildPaymentOptions` collects the player's own area resource cards (type/
  capacity/depletion from catalog + view, workers already on each from `workerPool.working`)
  plus the two per-player permanent resources; `inc`/`dec` (clamped ≥ 0, no upper clamp — the
  server validates), `reset`/`clearAll`/`toWire` (drops zeros), and a live `tallyLine`
  ("paying 2 mineral (need 2) · …") that is a *hint*, never an enforcement — the server's
  `IncorrectResourcePayment`/`InsufficientWorkers`/`IllegalResourcePayment` rejections are the
  authority and render with bespoke messages. Two more pure helpers feed the "need" side of that
  hint for build/purchase commands: `buildCostOf(command, catalog, view?)` derives the `Cost` from
  the catalog (count-multiplied for `BuildWorkers`; race-dependent lookups for `BuildBase`/
  `BuildTransport`/`BuildWorkers` resolve the player's race via `view`), returning `undefined`
  rather than a false zero when it can't be resolved; `workerAvailabilityLine(view, player)` renders
  a `workers: N available · M unavailable` line from the player's `workerPool`. Both are exported
  from the core barrel purely for a consumer (the `ui-browser` console's `PaymentEditor`) to surface
  cost/availability alongside the tally — no new editor state, no legality change.
- **`setEditors.ts`** — checkbox choice builders for `DiscardCombatCards` (own hand, catalog
  names, preselection from the chosen legal command), `UseSpecializedStrategy`
  (`recoverableCardChoices`: own discard pile ++ own combat-card draw pile, each row labeled with
  its source), and `Retreat` units, plus the starting-forces row model with immutable `with*`
  updaters producing the edited command (`withResolution` keys `PlayEventCard.resolutions` by card,
  in `cards` order, and keeps the field present as `[]` when cleared — the strict decoder rejects a
  missing one).

  **Where the starting roster comes from is a ruleset question, `GAL-BW-145`.** `startingUnitRoster`
  answers it and `startingForcesRows` is index-aligned to whatever it returns: base game — the
  player's Faction Sheet (`GAL-BG-140`); **Brood War — his own chosen Stage I Leadership card**
  (`LEAD-BW-060`), because a Brood War Faction Sheet's `startingUnits` is structurally empty, the
  roster having moved onto the card. This mirrors the engine's own single resolver
  (`SetupQuery.startingRosterFor`), which both its decider and its legal-command generator read, so
  the offering and the ruling cannot disagree about what a player is placing — and a client listing
  must not disagree with either. It is not a cosmetic label difference: `PlaceStartingForces.
  unitAreaIndexes` is index-aligned to the roster and sized by it, so a listing LONGER than the real
  roster has rows that match no legal candidate and cannot be placed at all. A missing catalog, a
  seat absent from the view, or Brood War with no Stage I card on record all yield `[]` — never a
  guessed roster.
- **`resolutionEditor.ts`** — the Event-card resolution model. See below.

### `resolutionEditor.ts` — `PlayEventCard.resolutions` (iteration 5 Stream 3)

A pure core module, sibling of `paymentEditor.ts`, driven by two inputs: the catalog's typed
effect (`EventCardDef.effects` — *which* editor shape the card needs and its printed bounds:
`maxAreas`, `maxUnits`, `transportRouteCount`, `maxTransportsToRelocate`, the OR-branch list) and
the **offered candidates** (which supply the legal option sets without any client-side rulebook —
the distinct `(planet, areaIndex)` pairs a gift may land in, the routes that exist, the areas that
are depletable, the technologies purchasable and their canonical payments).

`resolutionModelsFor(card, def, candidates, ctx) → ResolutionModel[]` and
`toResolution(model, selection) → EventCardResolution`, with `selectionFrom`/`seedSelection` as the
inverse that seeds the editor from an offered candidate. Twelve model kinds cover the thirteen wire
variants — `endDrawsNear` covers both `GainConquestPointChoice` and `ExecuteAnotherEventCardChoice`
(one card, two branches, one form). Rules, all test-pinned:

- **Pure.** No prompting, no React, no I/O. The two frontends drive it.
- **No legality decisions.** It presents what the candidates and the catalog say; it never computes
  whether an area is friendly or whether a payment covers a cost. `IllegalEventCardResolution` is
  the authority.
- **Candidate-seeded, deviation allowed** — exactly `payment`'s contract. Every option list in the
  TUI carries an `[enter manually…]` escape hatch, so a deliberately-illegal resolution is still
  composable and its rejection renderable.
- **Never silently truncate.** Option lists are capped at `RESOLUTION_LIST_CAP` (200) and a capped
  list *always* carries `capNoticeLine`'s `showing 200 of 3,412 offered placements — any legal
  value may be entered directly`. There is deliberately **no** client-side filter guessing which
  resolutions are "sensible" — that would be a rulebook.
- **The two purchase variants reuse the payment editor.** `editPaymentWire` was split out of
  `runPaymentEditor` so a payment nested inside an `EventCardResolution` reaches the identical
  editor without fabricating a synthetic command around it; a `free: true` grant renders
  `free — payment must be empty` instead of a zero-cost tally (a zero tally reads as "you *may*
  pay nothing").
- **No new TUI prompt primitive.** `relocateTransports` (a transport → route map) and `swapZAxis`
  (two ordered endpoint picks) are composed from repeated `select`s in `tui/editors.ts`, the way
  `startingForcesRows` drives a per-row `select`. `prompts.ts` is unchanged.

**Redaction** is the highest-risk surface here, and it is handled in one place —
`labelEventCardForViewer` in `commands/labels.ts` — branching on the presence and shape of the wire
field, never on comparing the viewer to the owner:

- a `DrawnUnread` card is hidden from **everyone including its owner** until Step 8 and is rendered
  `an unread event card (#N)`, never by printed name;
- an id the view does not carry at all (another player's `Revealed` cards are stripped out — only
  `drawnEventCardCounts` survives) is likewise never named;
- an `InPlayArea` card **is public**, which is exactly why Saboteur/Informant's
  `ChooseOpponentsEventCardChoice` may list opponents' cards by name. That is correct and
  intended, and is stated in a comment on `resolutionEditor.ts`'s `opponentsCards` so a later
  reader does not "fix" it.

**The End Draws Near and Informant walk into the card they execute.** `ExecuteAnotherEventCardChoice`
(The End Draws Near) and Informant's `ChooseOpponentsEventCardChoice` make another card execute, and
that card may need a resolution of its own. The engine enumerates it into the same `resolutions`
map (`LegalCommandGenerator.recursiveEventCardResolutions`), crossing every pick with every
resolution of the executed card — for Surprise Assault, every unit subset × destination.

This used to be a known limitation: the editor only offered executed cards that need no
resolution, and a lone The End Draws Near stayed a "pick", so its bucket became hundreds of flat
leaves whose labels did not say which units would move (`move 1 unit(s) to Char area 0` twice). A
replay of 240 seeded engine playouts through the menu found 1,761 such look-alike leaves, and
~14,000 offers inside collapsed two-card buckets that the editor could not build at all.

Now:

- `nextResolutionStep(cmd, done, legal, ctx)` is the editor walk both frontends share. It returns
  the command's own cards in order, then any card an answered card executes (`executedCardOf`),
  marked `executedBy`. An executed card's candidates are the offers that go with the answer just
  given for its executor (falling back to every offer for it when that answer deviated).
  `pruneUnreachedResolutions` drops a representative's nested answer that the user's walk no
  longer reaches (taking the conquest point instead). Cycles cannot form: a card already in the
  walk is never queued twice.
- `endDrawsNearModel` lists every card the engine offered as `executable`; `needingResolution` is
  left for view-only extras the engine did not offer and the walk could not seed.
- `grouping.ts` collapses a single-card The End Draws Near / Informant bucket into the editor when
  any of its offers carries a nested resolution; a plain pick stays one leaf per offer.

## Manual composer (`core/commands/composer.ts`)

`compose <Type>` support: `suggestionsFor(field, {view, catalog, seat})` provides best-effort
candidates per field kind (placed planets, own units, own hand, all routes, the six factions,
…), `parseScalar` handles free-text entry, and `subFieldsOf` describes object-shaped kinds
(attachment, routeEndpoint, orderId, upgrade, resourceCardId) for sub-field-wise prompting.
Free entry is always allowed — the composer's purpose *includes* crafting deliberately-illegal
commands to exercise rejections (including overriding `player` to provoke the server's `403`
impersonation guard).

## Deviations from the plan

- `BuildUnit.unit` is a bare catalog `UnitDefId` string on the wire (not a composite
  `UnitId`); it is spec'd as a catalog-driven enum-like field rather than one of the listed id
  kinds, and labeled via `catalog.unitName`.
- `labelCommand` receives `{catalog, routes}` (per the measured code, not the plan's original
  `{catalog, routes, orderStacks?}`). **Historical note, now resolved:** through iteration 5,
  `RevealOrder`'s label could NOT name the order's planet at all: the wire command named the order
  by `OrderId`, which bakes in the order's type, and PLAN-BG-060 hides a face-down order's type
  from every viewer including its own owner — the redacted `orderStacks` (owner + stack position
  only) could never recover which specific `OrderId` sat where without guessing (two attempts at
  guessing were tried and reverted; see commit `b623d11`). The label was the bare `(#N)` form. The
  engine's `bf6039b` (this iteration's follow-up, 07-live-defects.md §B2) changed
  `RevealOrder(player, order)` to `RevealOrder(player, planet)` — the engine resolves the
  top-of-stack order itself, so the command now names only the (already-public) planet. Nothing
  new leaks: `OrderPlaced` already announces which planet holds a face-down order, just not its
  type, and `RevealOrder`'s field never carries that. `labelCommand`'s `RevealOrder` case now reads
  `reveal your face-down order on <planet>`, and `catalogOfCommands.ts`'s spec groups by `planet` —
  a real, meaningful drill level, one entry per revealable planet, exactly what `legalCommands`
  offers. `orderStacks` plumbing was never added and still isn't needed. Otherwise labels still
  name only what the command itself carries (a `BuildUnit` label names unit + area, not the active
  planet — which the §7.3 context banner supplies instead).
- **Iteration 5 Stream 2 / B3** (07-live-defects.md §B3) added a third `LabelCtx` field,
  `battlePlanet?: PlanetId` — the open `BattleFrame`'s planet, the reference point a `Retreat`'s
  `route` is read against. `labelFieldValue` also grew an optional 4th parameter, `meta?: {type,
  fieldName}`: every `routeId` groupBy level used to mean the same thing (`labelRoute`'s bare `r4
  (a ↔ b)`), but `Retreat.route` needs the opposite — the DESTINATION planet's name, not the
  route's — so `grouping.ts` now passes the command type + field name down and `labelFieldValue`
  special-cases exactly `{type: 'Retreat', fieldName: 'route'}` ahead of the normal `kind` switch;
  every other `routeId` field (`BuildTransport.route`, `TransportUnit.route`, …) is unaffected.
  `context.ts`'s `labelCtx()` grew a third parameter, `view?: PlayerView`, so TUI call sites that
  have a view on hand can populate `battlePlanet` via `findFrame(view, 'BattleFrame')?.planet`
  without every caller re-deriving it by hand.
- **Iteration 5 Stream 3** added a fourth `LabelCtx` field, `view?: PlayerView`, read by exactly
  one thing: `labelEventCardForViewer`, which classifies an `EventCardId` by its wire location so a
  `DrawnUnread` card is never rendered by name. Without it, event-card ids inside a resolution
  render as a bare `event card #N` — the safe direction, never the leaky one.
- Doc 03 §6 specifies `resolutionModelFor(...): ResolutionModel` (singular). The shipped export is
  **`resolutionModelsFor(...): ResolutionModel[]`**: two designs print an OR between two
  *differently-shaped* branches — Invasion Preparation (`GainUnitsOrTransports`) and Emergency
  Rerouting (`RelocatesOrGrantsTransports`) — and returning one model per branch keeps every model
  mapping to exactly one wire variant, which is what doc 03's own 12-kinds-for-13-variants table
  intends. Every other card returns a single-element list; the frontend picks the branch first.
- Doc 03 §3 suggests describing `resolutionMap` in `composer.ts`'s `subFieldsOf`. It is not:
  prompting a 13-variant `@kind`-tagged union sub-field-wise would be strictly worse than the
  editor the confirmation screen already offers for the `eventCardResolution` aspect. Instead
  `compose PlayEventCard` prompts `cards` (own revealed cards, or comma-separated ids), starts
  `resolutions` at `[]` — present, never missing — and hands the rest to the editor.
