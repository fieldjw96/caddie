// The one place a stored Player becomes the Strengths a Fit Score weighs.
//
// app/ranking.tsx ranks the roster on whatever the reader has set the sliders to;
// scripts/ingest-rankable.ts and app/api/health/route.ts ask whether anyone is ranked at all
// under DEFAULT_WEIGHTINGS. All three need the same mapping from a `PlayerView` to `fitScore`'s
// three Strengths, and a second copy of it is a second place a check could disagree with the
// page it is checking.
//
// Pure: handed its roster, its Traits and its Weightings, it reads no database and no clock.
// The grouping rule is not restated here either — `rankFits` is asked.

import {
  fitScore,
  rankFits,
  type FitCourseTraits,
  type RankedFits,
  type Weightings,
} from "./fit";
import type { PlayerView } from "./page/data";

/**
 * One roster's Fit Scores at one Course, in `rankFits`' three groups: those resting on the
 * whole Weighting and so ranked, those resting on part of it, and those with no Fit Score.
 * `weightings` is an argument rather than a default so a caller has to say which it means.
 */
export function rankRoster(
  roster: readonly PlayerView[],
  traits: FitCourseTraits,
  weightings: Weightings,
): RankedFits<PlayerView> {
  return rankFits(
    roster.map((player) => ({
      player,
      fit: fitScore(
        traits,
        {
          skill: player.skill?.value ?? null,
          consistency: player.consistency?.value ?? null,
          low_rounds: player.lowRounds?.value ?? null,
        },
        weightings,
      ),
    })),
  );
}
