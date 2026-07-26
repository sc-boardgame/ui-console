# 5. The command layer

The heart of the "user-friendly curl wrapper": turning the server's `legal-commands` array
into navigable menus, and the chosen command back into exactly the JSON the server's strict
decoder accepts.

## `COMMAND_SPECS` (`core/commands/catalogOfCommands.ts`)

One record per `@type` — all 65 commands (the base game, M9's combat abilities/keywords, and
iteration 5's M10.2–M10.5/M11.1–M11.6 catch-up) — carrying: `phase` (which game context it
belongs to), `summary` (menu label), `fields` (ordered `FieldSpec`s: name + kind +
optionality + prompt metadata), `groupBy` (the drill-down key order), `editable` (which
client-filled aspects it has: `payment`, `cardSet`, `unitList`, `areaList`). This table is the
single source read by grouping, labels, the serializer, and the composer; a test pins it to
exactly the 65-command roster, and the cross-repo drift alarm (ch. 8) pins the roster *and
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
  names, preselection from the chosen legal command) and `Retreat` units, and the
  starting-forces row model (index-aligned to the faction's fixed catalog roster) with
  immutable `with*` updaters producing the edited command.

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
  `{catalog, routes, orderStacks?}` — `RevealOrder`'s label ended up NOT naming the order's planet
  at all: PLAN-BG-060 keeps a face-down order's type/planet binding hidden even from its own
  owner, and the redacted `orderStacks` (owner + stack position only) can't recover which specific
  `OrderId` sits where without guessing. The label is the bare `(#N)` form; see the long comment
  on `labelCommand`'s `RevealOrder` case). Otherwise labels still name only what the command
  itself carries (a `BuildUnit` label names unit + area, not the active planet — which the §7.3
  context banner supplies instead).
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
