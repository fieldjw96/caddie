// Which of a Course's `tees` is the men's championship tee: the one whose own card carries
// both a Slope and a Course Rating for the published total. OpenGolfAPI lists one row per
// gender, in no consistent order, and only one of the rows at a given yardage may carry a
// Course Rating. Picking "the first row at the published yardage", as every caller used to do
// on its own, can land on a women's row that has no Course Rating at all, or one that does,
// which builds a men's Field's Trait from a women's Slope and Rating. See ticket #205.
//
// This is the one place that compares a tee's `yardage` to the published total, so that the
// three callers that need a championship tee (lib/course-traits.ts, lib/page/load.ts and
// lib/opengolfapi/holes.ts) cannot drift apart on how they pick one.

import type { CourseTee } from "../db/schema";

/** A `CourseTee` known to carry both a Slope and a Course Rating. */
export type RatedCourseTee = CourseTee & { slope: number; rating: number };

export type ChampionshipTeeResult =
  | { readonly status: "matched"; readonly tee: RatedCourseTee }
  /**
   * At least one tee's `yardage` matches the published total, but none of them is a `male` (or
   * unstated-gender) tee carrying both a Slope and a Course Rating. `matchingTeeNames` names
   * every tee that matched the yardage, in Source order, so a caller can say which tee it was.
   */
  | { readonly status: "no-rated-tee"; readonly matchingTeeNames: readonly string[] }
  /** No tee's `yardage` matches the published total at all. */
  | { readonly status: "no-matching-tee" };

function isRated(tee: CourseTee): tee is RatedCourseTee {
  return tee.slope !== null && tee.rating !== null;
}

function normalizedGender(tee: CourseTee): string | null {
  return tee.gender === null ? null : tee.gender.trim().toLowerCase();
}

/**
 * Picks the championship tee from a Course's `tees` and its `publishedYardage`. The candidates
 * are the tees whose `yardage` equals `publishedYardage`. Returns the first candidate, in
 * Source order, whose `gender` is `male` (trimmed, case-insensitively) and which carries both a
 * Slope and a Course Rating; failing that, the first candidate whose `gender` is `null` and
 * which carries both numbers. Never returns a candidate whose `gender` is any other non-null
 * value, such as `Female`.
 */
export function pickChampionshipTee(
  tees: CourseTee[] | null,
  publishedYardage: number | null,
): ChampionshipTeeResult {
  if (!tees || publishedYardage === null) return { status: "no-matching-tee" };

  const candidates = tees.filter((t) => t.yardage === publishedYardage);
  if (candidates.length === 0) return { status: "no-matching-tee" };

  const male = candidates.find(
    (t): t is RatedCourseTee => normalizedGender(t) === "male" && isRated(t),
  );
  if (male) return { status: "matched", tee: male };

  const unstated = candidates.find(
    (t): t is RatedCourseTee => normalizedGender(t) === null && isRated(t),
  );
  if (unstated) return { status: "matched", tee: unstated };

  return {
    status: "no-rated-tee",
    matchingTeeNames: [...new Set(candidates.map((t) => t.name))],
  };
}
