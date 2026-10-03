# 8. The wire-contract drift alarm

## The problem, and the decision

This repo hand-writes TypeScript mirrors of engine-owned shapes: the 48-command union,
the event and rejection kind rosters, the `PlayerView` model. The engine (Java) declares the
same things as sealed record hierarchies. Is that duplication?

**Decision: the Java ↔ TS mirror is accepted — it is the client's typed declaration of the
wire contract, not duplicated logic** (no rule, legality check, or state fold exists on both
sides; that boundary is absolute). Full type codegen / an IDL was considered and deferred: the
wire format is owned by the server's reflection codec (no schema artifact exists),
discriminated-union codegen is clunky, the contract still grows milestone by milestone, and
this client's *tolerant* typing (unknown-kind fallbacks) is a feature codegen'd strict types
would remove. **Within TypeScript, duplication is refused**: ui-browser (hookup Phase 2/3)
must consume this repo's `src/core/` rather than growing a second mirror — that is what the
isomorphic-core constraint exists for.

What makes the accepted mirror safe is a **drift alarm** modeled on the server's own
codec-registry pattern (a build test that fails when the engine grows a command the codec
misses): adding, removing, or renaming a wire variant now breaks exactly two builds — the
engine's until its manifest is regenerated, then this repo's until the rosters catch up —
instead of silently drifting.

## Engine side (`rulesEngine`)

- **`engine.WireManifest`** (main sources) reflects over the sealed `Command`,
  `RedactedEvent`, and `Rejection` hierarchies (`getPermittedSubclasses` +
  `getRecordComponents`) and renders a deterministic JSON manifest: every variant's name and
  its record component names in declaration order — exactly the JSON keys the server codec
  reads/writes. Name-level only, deliberately: rich enough to catch every add/remove/rename,
  cheap enough to never need per-variant maintenance. A non-record variant throws — it would
  need a manifest-shape rethink, not silent tolerance.
- **`docs/data/wire-manifest.json`** — the committed copy
  (`manifestVersion: 1`; 66 commands, 117 redacted events, 130 rejections as of
  rulesEngine `70a79f8` — 111/202/205 as of `6c077f2`, 112/204/205 as of `6e614ce`, see below — the Accelerated Progress two-command split, `cf028d6`, is the most
  recent variant-adding change: `Command.ResolveDrawnEventCard`,
  `RedactedEvent.EventCardDrawnForImmediateExecution`, and three rejections).
- **`engine.WireManifestTest`** — fails the build when the committed file no longer matches
  the hierarchies, always writing the fresh copy to
  `build/reports/wire-manifest/wire-manifest.json` (regeneration = copy it over the committed
  file). It also pins the two structural invariants clients rely on: every command's first
  component is `player`; every rejection's last component is `rule`.

## Client side (this repo)

**`src/core/model/wireManifest.test.ts`** reads the *sibling checkout's* committed manifest
(`../rulesEngine/docs/data/wire-manifest.json`) and diffs, with exact
`{missingHere, staleHere}` failure output:

1. `COMMAND_SPECS` / `ALL_COMMAND_TYPES` ⟷ manifest command names, both directions;
2. every command spec's field list (`['player', ...fields]`) against the manifest's, **in
   order** — this is what pins `toWireJson`'s strict emission to reality;
3. `EVENT_KINDS` ⟷ redacted-event names (every kind also has a formatter, via the
   `event.test.ts` exhaustiveness check — so a new engine event forces a new formatter);
4. `REJECTION_KINDS` ⟷ rejection names (likewise chained to `REJECTION_MESSAGES`);
5. the `rule`-last invariant our rejection formatter relies on.

When the sibling repo isn't checked out (standalone clone/CI), the suite **skips with a loud
warning** rather than failing — the alarm is a workspace guarantee, not a portability
constraint.

## The loop in practice

Engine M9 adds a command → `WireManifestTest` fails → developer copies the regenerated
manifest → `wireManifest.test.ts` here fails naming the exact variant → adding the
`COMMAND_SPECS` entry (and, for events/rejections, the formatter — their own exhaustiveness
tests insist) restores green. First full run of the alarm against the real engine passed with
zero diffs — the hand-written rosters were already field-for-field exact.

This loop then ran for real when M9 (combat cards/keywords) landed in the engine: the alarm went
red naming the 8 new commands / 13 events / 14 rejections, and catching up the rosters +
formatters — plus the un-alarmed `BattleFrame` reshape (`pending`/`triggeredSplash`/
`battleWideDetector`, `MobilizeFrame.recallUsed`), which the manifest doesn't cover and had to be
reconciled against the engine's serialized view by hand — restored green at 48/83/94. M10.1
(building level progression + tech-required units) then ran the same loop again for a smaller
delta: `BuildUnit` gained a trailing `destroys` field (a field-list change the alarm's in-order
check catches) plus 2 new rejections, restoring green at 48/83/96.

**Iteration 5's catch-up** (`docs/agents/tasks/iteration5/01-wire-contract-catchup.md`, engine
M10.2–M10.5 + M11.1–M11.6 — Research orders/technologies/special orders, then the full Event-card
effects milestone) was the largest run of this loop to date: the alarm went red naming **17**
missing commands, **7** stale field lists, **32** missing events, and **22** missing rejections.
Catching up `commands.ts`/`events.ts`/`rejections.ts` (plus placeholder `COMMAND_SPECS` entries,
event formatters, and rejection messages — honest one-line sentences, not `TODO`s, left for
docs 02/03/04 to replace) restored green at **65/115/118**.

As before, un-alarmed state-shape drift had to be reconciled by hand against the engine's Java
sources and `rulesEngine/docs/api-reference.md` §8.2/§8.5/§9 (the manifest covers `Command`/
`RedactedEvent`/`Rejection` only — never `Frame`, enums, or the catalog):

- a whole new frame, `Frame.ResearchFrame` (`order`, `planet`, `step`, `purchasedCombatDeckCards`);
- three new fields on `PlanningFrame` (`pendingPreemptiveActionChoices`,
  `pendingUnexpectedActionChoices`) and `RegroupingFrame`, which also lost its index-signature
  escape hatch (`{ step?: RegroupingStep; [field: string]: unknown }`) for a real shape (`step`,
  `owesDiscard`, `pendingStrategyChoices`);
- `BuildFrame.specialDiscountUsed`;
- three new `BattleFrame` fields (`battleWideBonus`, `mustPlayCardsFirstFaceUp`,
  `pendingAdaptiveDraw`) plus the new `AdaptiveStrategyDraw` type it references;
- four new/fixed enums: `ResearchStep` (three values — the engine's own api-reference §8.5 lists
  only two, but `engine/state/ResearchStep.java` and its §3.6 both have a third,
  `SPECIAL_CAPABILITY`; the code won), `SpecialResearchCapability`, `TechnologyDestination`, and a
  fixed `VictoryKind` (missing `SPECIAL` before this run);
- five catalog shapes (`CatalogJson` schemaVersion 16 → 31: new `moduleSpaceLimit` and
  `specialVictoryObjectives` components; `EventCardDefJson`/`ModuleDefJson`/`CardDefJson` gained
  `abilities`/`strategy`/`effects`; `TechnologyOutcomeJson` gained `unlock`), plus new
  `catalogIndex.ts` accessors (`moduleSpaceLimit`, `eventCardDef`, `buildingDef`,
  `technologyOutcome`, `techNamesInDeck`) docs 02–04 read.

This run also reaffirmed the loop's core promise: the alarm named every drifted variant and field
list exactly, in both directions, so nothing was caught by surprise later — the only surprises
were the un-alarmed frame/enum/catalog items above, all of which the manifest explicitly
disclaims covering.

**The rulesEngine `6c077f2` catch-up** (BW10.10–BW11: the remaining Stage II Leadership cards,
all twelve Stage III cards, the Brood War Event-card catalog seam, Encrypted Data Chip/Xel'Naga
Artifact and Desperate Measures) ran the loop again from the
`1af0191` pin: the alarm named **12** missing commands, **29** missing events and **14** missing
rejections (no field-list changes), restoring green at **111/202/205**. Un-alarmed shape drift,
reconciled by hand against `api-reference.md` §8/§9: `PlanningFrame.pendingOrderStackRotationChoices`
/`doubleOrderPlacers`, `BuildFrame.freeBuildUsed`, four `RegroupingFrame` fields
(`pendingFreeUnitPlacement`, the sealed `pendingPsiDisruptor`, `leadershipCardsRevealedThisPhase`,
`pendingLeadershipCardResolutions`), `Player.armedLeadershipCards`, `GameState.conquestPointTokens`/
`transportImmunity`, two new nested `LeadershipCardResolution` variants (`DestroysTransports`,
`ChoosesPlanet`), a new `EventCardResolution.ReceiveResourceTokensAndFreeTechnologyChoice` (with
its `EventCardEffect` kind and a pick-style editor model), sixteen new `LeadershipCardEffect`
kinds, and catalog schemaVersion 65 → 75 (`EventCardDefJson.availability`,
`broodWarEventDeckRemovalCounts`). The catalog half now has its
own golden-backed check, `model/catalogGolden.test.ts`, which fails when the engine adds a
Leadership-card effect kind this client does not name.

**The rulesEngine `6e614ce` catch-up** (BW11 Event cards: Subtle Planning #39, Heroic Strategy #41,
Fortified Position #40, Inspiring Leadership #42) moved the pin from `401b8b1`: the alarm named
**1** missing command (`UseSubtlePlanning`) and **2** missing events (`SubtlePlanningUsed`,
`UnusedLeadershipCardExecuted`), no rejections, restoring green at **112/204/205**. Un-alarmed
shape drift, reconciled by hand against `api-reference.md` §3.8.1/§8/§9: `DefendFrame` gained a
leading `player` (Fortified Position opens it above the `RegroupingFrame`), `Skirmish` gained
`revealedFinalHealth`, `PendingLeadershipChoice.deferred` became live, two new nested
`EventCardResolution` variants (`DefendOrderChoice`, a pick; `ExecuteLeadershipCardChoice` with its
`Placement` list, a form) with editor models, and catalog schemaVersion 75 → 79 (four new
`EventCardEffect` kinds, three new `GainCondition` kinds inside Heroic Strategy's loosely typed
abilities). `model/catalogGolden.test.ts` now also fails when the engine adds an Event-card effect
kind this client does not name (`EVENT_CARD_EFFECT_KINDS`).

## What the alarm explicitly does NOT cover: nested record components

The engine's manifest is deliberately name-level and **top-level only** — each variant's own
record components, not the shapes those components refer to. `PlacePlanet` is
`['player', 'planet', 'attachment']` in the manifest, and nothing there describes what an
`Attachment` looks like.

That gap has now cost us once. Engine commit `b7d2bc8` renamed
`Command.PlacePlanet.Attachment`'s middle component `existingSide` → `existingPlanetPrintedSide`
(both sides of the join are now named in their own tile's printed frame). The manifest was
unchanged, the alarm stayed green, and `labels.ts` — still reading `existingSide` — printed
`place planet Abaddon, attached to Vyctor V/undefined (via its EAST side)` in live play.

The same exposure applies to every other nested wire shape the console mirrors by hand:
`Attachment`, `RouteEndpoint`, `Upgrade`, `ResourceCardId`, the `PaymentWire` entry, and the
thirteen `EventCardResolution` variants.

Two mitigations, neither of which is "extend the manifest" (that is the engine's call, not ours):

1. **`labels.test.ts`'s `undefined` sweep** — every command spec, instantiated with realistic
   values, must produce a label containing neither `undefined` nor `NaN`, and the same for every
   optional field left absent, every `groupBy` drill level, and every `EventCardResolution`
   variant. A nested rename now shows up as a failing label rather than as prose in production.
2. **Tolerate both spellings where a rename is known**, and never interpolate a value the wire
   may not carry: `labels.ts`'s `optionalText`/`suffix` helpers drop the whole component instead
   of rendering a hole, and `attachmentPrintedSide` reads whichever of the two names is present so
   the console stays readable against a server pinned to either engine.
