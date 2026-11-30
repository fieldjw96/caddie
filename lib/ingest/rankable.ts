// Whether the next Tournament can be ranked, as two pure decisions over what the earlier ingest
// stages have already stored.
//
// `checkRankable` asks whether the inputs for a ranking are there at all. Three ways a run can
// finish healthy everywhere and still fail it: no `courses` row is matched to the next
// Tournament; its Course is matched but has no Course Trait; or no Player anywhere has any
// Strength. Any one of them means the ranking page renders zero Player rows.
//
// Passing it is not the same as having an answer, and nothing here should be read as saying it
// is. From 23 November production passed all three and still ranked nobody: PGA West had no
// stored `slope_rating_gap`, which carries a quarter of the declared Weighting, so every one of
// 102 Fit Scores rested on part of the Weighting and `rankFits` put none of them in an order.
// `checkAnyoneRanked` below asks for the answer itself instead of its inputs, over the groups
// the page's own ranking produces.
//
// Pure: scripts/ingest-rankable.ts gathers what these read from the database and prints the
// verdict; this file only decides it, so every case is one test away from the passing one, and
// none of them needs a database to check.

import type { FitScore } from "../fit";

export type NextTournament = {
  name: string;
  /** The Course name as the schedule's own Source recorded it, whether or not it matched. */
  courseName: string | null;
  /**
   * The matched `courses` row id, resolved the same way lib/page/data.ts's `matchCourse`
   * resolves it for rendering: `tournaments.courseId` where stored, otherwise the row whose
   * name matches `courseName` exactly, ignoring case and spacing. The caller must resolve it
   * that way rather than passing the raw stored column, or this can fail a Tournament the
   * page would actually render fine.
   */
  courseId: number | null;
};

export type RankableInput = {
  /** The Tournament whose start date is soonest, or null once the season has none left. */
  next: NextTournament | null;
  /** Course Traits stored for `next.courseId`. Irrelevant, and ignored, when it is null. */
  courseTraitCount: number;
  /** Whether any Player anywhere has a non-null Strength of any kind. */
  anyPlayerHasStrength: boolean;
};

export type RankableResult = { ok: true } | { ok: false; reason: string };

/** As much of one Player's Fit Score as `checkAnyoneRanked` reads: every Trait's working. */
type RankedEntry = { fit: Pick<FitScore, "components"> };

/**
 * `rankFits`' three groups, narrowed to what this decision reads. Any `RankedFits<P>` is one,
 * whatever its Player type, so lib/rank-roster.ts's result goes straight in.
 */
export interface RankedRoster {
  scored: readonly RankedEntry[];
  partial: readonly RankedEntry[];
  unscored: readonly RankedEntry[];
}

const count = (n: number, noun: string) => `${n} ${noun}${n === 1 ? "" : "s"}`;

/**
 * Whether the page has an answer: at least one Player whose Fit Score rests on the whole
 * Weighting, which is the only group `rankFits` puts in an order. Asked of the groups
 * lib/rank-roster.ts produces under `DEFAULT_WEIGHTINGS`, so this cannot disagree with what the
 * page renders for a reader who has not touched a slider.
 *
 * Separate from `checkRankable` rather than folded into it, because it is a different question
 * asked of different data: `checkRankable` counts stored rows, this one reads Fit Scores. It is
 * also why lib/page/choose-tournament.ts does not ask it — falling forward past a Tournament
 * that ranks nobody would change which Tournament the page is about, which is a product
 * decision and not a check's to make.
 *
 * The Traits named in the failure are read off the groups' own `components`: a Trait with a
 * non-zero Weighting and no value for this Course is one no Fit Score can ever rest on, so it
 * is the Trait to go and store. Every entry carries the same Course and the same Weightings, so
 * one of them answers for all.
 */
export function checkAnyoneRanked(
  tournamentName: string,
  ranked: RankedRoster,
): RankableResult {
  if (ranked.scored.length > 0) return { ok: true };

  const anyEntry = ranked.partial[0] ?? ranked.unscored[0];
  const missing = (anyEntry?.fit.components ?? [])
    .filter((c) => c.weight > 0 && c.traitValue === null)
    .map((c) => c.trait);

  const gap =
    anyEntry === undefined
      ? "The roster is empty, so there is nothing here to rank and nothing to say about the Course either. lib/roster.ts selects the roster on stored Results, so check that `npm run ingest:results` is storing this season's."
      : missing.length > 0
        ? `This Course has no stored value for ${missing.join(", ")}, and ${missing.length === 1 ? "that Trait carries" : "those Traits carry"} a non-zero Weighting by default, so no Fit Score here can rest on the whole Weighting. Store ${missing.length === 1 ? "it" : "them"} for this Course, or find why \`npm run derive:course-traits\` derived no value for ${missing.length === 1 ? "it" : "them"}.`
        : "This Course has a value for every Trait the default Weightings count, so the gaps are in the Players' own records: check that `npm run derive:strengths` is deriving every Strength the Weightings call for.";

  return {
    ok: false,
    reason:
      `Next Tournament: ${tournamentName}. No Player's Fit Score rests on the whole ` +
      `Weighting: ${count(ranked.partial.length, "Player")} rest on part of it and ` +
      `${count(ranked.unscored.length, "Player")} have no Fit Score at all. The page ` +
      "therefore shows no numbered ranking, no leader and no “Top of the fit”, " +
      `however many rows it renders. ${gap}`,
  };
}

export function checkRankable(input: RankableInput): RankableResult {
  const { next } = input;

  // Nothing is scheduled to rank, which is a real off-season state, not a broken one: it is
  // out of scope here and already reported in plain words by derive:strengths.
  if (next === null) return { ok: true };

  if (next.courseId === null) {
    if (next.courseName === null) {
      return {
        ok: false,
        reason:
          `Next Tournament: ${next.name}. The schedule recorded no Course name for it at ` +
          "all, so none can be matched to a `courses` row. That is the condition that " +
          "renders zero Player rows: find why `npm run ingest:schedule` read no venue for " +
          "this Tournament.",
      };
    }
    return {
      ok: false,
      reason:
        `Next Tournament: ${next.name}. Its Course, ${next.courseName} as the schedule ` +
        "recorded it, is not matched to a `courses` row. That is the condition that " +
        `renders zero Player rows: match ${next.courseName} to a \`courses\` row (\`npm run ` +
        "ingest:courses` matches it by this name) before the next run.",
    };
  }

  if (input.courseTraitCount === 0) {
    return {
      ok: false,
      reason:
        `Next Tournament: ${next.name}. Its Course is matched but has no Course Trait, so ` +
        "there is nothing to weight a Fit Score against and the ranking renders zero Player " +
        "rows. Run `npm run ingest:course-facts` then `npm run derive:course-traits` for " +
        "this Course, or find why the first found nothing for it.",
    };
  }

  if (!input.anyPlayerHasStrength) {
    return {
      ok: false,
      reason:
        `Next Tournament: ${next.name}. No Player has any Strength, so none can be ranked ` +
        "at any Course. Check that `npm run ingest:results` is storing this season's " +
        "results and that `npm run derive:strengths` is deriving from them.",
    };
  }

  return { ok: true };
}
