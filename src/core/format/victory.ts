// Rendering for `engine.state.VictoryResolution` — the explanation that now travels with a game's
// outcome (rulesEngine `0e05081`). `GameOverFrame.kind` used to be a bare `VictoryKind` string and
// `Event.GameEnded` carried the same; both now carry the full resolution, so "who won" and "why"
// are one value and every surface renders them the same way from here.

import type { Tiebreak, VictoryResolution } from '../model/view.js'
import { VICTORY_RESOLUTION_KIND } from '../model/view.js'
import type { ScenarioGoal, VictoryKind } from '../model/enums.js'

/** What the winners of a scenario did. */
const SCENARIO_GOAL: Record<ScenarioGoal, string> = {
  BOTH_CRYSTALS_HOME: 'both crystals are home',
  BOTH_HEROES_DESTROYED: 'Kerrigan and Zeratul are destroyed',
  CONQUEST_POINTS: 'enough conquest points',
  OVERMIND_REACHED: 'the Overmind was reached',
  RAYNOR_DEFEATED: 'the base on Dylar IV or Jim Raynor is destroyed',
  ROUNDS_SURVIVED: 'held out to the last round',
  DYLAR_IV_FALLEN: 'Dylar IV fell to the Zerg, or its Terran base is destroyed',
  ZERG_BASES_DESTROYED: 'every base of the Overmind is destroyed',
  END_DRAWS_NEAR: 'two "The End Draws Near" were played',
}

/**
 * The `VictoryKind` a resolution corresponds to. Tolerant of an unknown `@kind` so an engine that
 * adds a fourth branch degrades to the raw tag rather than throwing inside a status line.
 *
 * `ELIMINATION` is deliberately unreachable here: it is a `VictoryKind` with no `VictoryResolution`
 * branch of its own, because a game that ends by elimination ends without any threshold or tiebreak
 * to explain — the engine reports it through `PlayerEliminated` plus an empty field, never here.
 */
export function victoryKindOf(resolution: VictoryResolution | undefined): VictoryKind | string {
  if (!resolution) return '?'
  return VICTORY_RESOLUTION_KIND[resolution['@kind']] ?? resolution['@kind']
}

/** `"decided by CONQUEST_POINTS"`, or `undefined` when nothing had to be broken. */
export function tiebreakSuffix(tiebreak: Tiebreak | null | undefined): string | undefined {
  return tiebreak?.decidedBy ? `decided by ${tiebreak.decidedBy}` : undefined
}

/**
 * One clause explaining WHY the game ended this way — not who won, which every caller already
 * prints. `undefined` when the resolution carries nothing worth saying (e.g. a normal victory with
 * a single crosser and no tie), so callers can append it conditionally rather than render an empty
 * parenthetical.
 */
export function victoryExplanation(resolution: VictoryResolution | undefined): string | undefined {
  if (!resolution) return undefined
  if (resolution['@kind'] === 'Scenario') return SCENARIO_GOAL[resolution.goal] ?? resolution.goal
  const parts: string[] = []
  switch (resolution['@kind']) {
    case 'Normal':
      if (resolution.crossers.length > 1) {
        parts.push(`${resolution.crossers.length} players crossed their threshold`)
      }
      break
    case 'Special':
      if (resolution.qualifiers.length > 1) {
        parts.push(`${resolution.qualifiers.length} players met their special objective`)
      }
      break
    case 'EndGame':
      parts.push(
        `the end of the game was reached (${resolution.endDrawsNearCards} "The End Draws Near"` +
          `${resolution.endDrawsNearCards === 1 ? '"' : ' cards'})`,
      )
      // Aldaris's special objective overrides the ordinary end-game comparison entirely, so a
      // reader who only sees conquest points would otherwise think the wrong player won.
      if (resolution.aldarisOverride) parts.push("Aldaris's objective overrode the comparison")
      break
  }
  const tie = tiebreakSuffix(resolution.tiebreak)
  if (tie) parts.push(tie)
  return parts.length > 0 ? parts.join('; ') : undefined
}

/** `"NORMAL victory"`, with the explanation appended when there is one. */
export function labelVictory(resolution: VictoryResolution | undefined): string {
  const base = `${victoryKindOf(resolution)} victory`
  const why = victoryExplanation(resolution)
  return why ? `${base} (${why})` : base
}
