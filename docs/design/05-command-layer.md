# 5. The command layer

The heart of the "user-friendly curl wrapper": turning the server's `legal-commands` array
into navigable menus, and the chosen command back into exactly the JSON the server's strict
decoder accepts.

## `COMMAND_SPECS` (`core/commands/catalogOfCommands.ts`)

One record per `@type` — all 40 base-game commands — carrying: `phase` (which game context it
belongs to), `summary` (menu label), `fields` (ordered `FieldSpec`s: name + kind +
optionality + prompt metadata), `groupBy` (the drill-down key order), `editable` (which
client-filled aspects it has: `payment`, `cardSet`, `unitList`, `areaList`). This table is the
single source read by grouping, labels, the serializer, and the composer; a test pins it to
exactly the 40-command roster, and the cross-repo drift alarm (ch. 8) pins the roster *and
field lists* to the engine's actual sealed hierarchy.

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
the live 440 became two route groups × one editor leaf.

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
  authority and render with bespoke messages.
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
- `labelCommand` receives `{catalog, routes}` only, so labels name what the command itself
  carries (a `BuildUnit` label names unit + area, not the active planet — which the §7.3
  context banner supplies instead).
