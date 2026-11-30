// `npm run ingest:rankable`. The verdict on everything else the ingest did: whether the next
// Tournament, the one the page is about to render, can actually be ranked. Runs after
// `ingest:report`, reads only what the earlier stages already stored, and fails loudly rather
// than letting a green run hide a page with no ranking on it.
//
// Two questions, in order, because passing the first is not passing the second. `checkRankable`
// asks whether the inputs are there: which of lib/ingest/rankable.ts's three conditions is
// true. `checkAnyoneRanked` then asks for the answer itself, over the groups lib/rank-roster.ts
// builds from the roster the page would render — because production passed the first question
// for six days while ranking nobody, every Fit Score resting on part of the Weighting.
//
// lib/ingest/rankable.ts holds both decisions; lib/ingest/rankable-query.ts and
// lib/ranking-query.ts are the gathering, both shared with app/api/health/route.ts; this just
// shapes it into the next Tournament and asks.

import { client, db } from "../db/migration-client";
import { DEFAULT_WEIGHTINGS } from "../lib/fit";
import { checkAnyoneRanked, checkRankable, type NextTournament } from "../lib/ingest/rankable";
import { gatherRankabilityData } from "../lib/ingest/rankable-query";
import { fitTraits, matchCourse } from "../lib/page/data";
import { rankRoster } from "../lib/rank-roster";
import { selectRankingInputs } from "../lib/ranking-query";
import { nextTournament } from "../lib/schedule/next-tournament";

async function main(): Promise<void> {
  const now = new Date();
  const { schedule, courses, traitCounts, anyPlayerHasStrength } =
    await gatherRankabilityData(db);
  const upcoming = nextTournament(schedule, now);
  const matchedCourse = upcoming
    ? matchCourse({ courseId: upcoming.courseId, courseName: upcoming.courseName }, courses)
    : null;
  const next: NextTournament | null = upcoming
    ? {
        name: upcoming.name,
        courseName: upcoming.courseName,
        courseId: matchedCourse?.id ?? null,
      }
    : null;

  const result = checkRankable({
    next,
    courseTraitCount: next?.courseId == null ? 0 : (traitCounts.get(next.courseId) ?? 0),
    anyPlayerHasStrength,
  });

  if (!result.ok) {
    console.error(result.reason);
    process.exitCode = 1;
    return;
  }

  if (next === null) {
    console.log("No next Tournament is scheduled, so there is nothing to rank.");
    return;
  }

  // The inputs are there. Whether they add up to a ranking is the other question, asked of the
  // same roster and the same Course Traits the page reads, under the declared Weightings a
  // reader sees before touching a slider.
  const { roster, traits } = await selectRankingInputs(
    db,
    next.courseId,
    now.toISOString().slice(0, 10),
  );
  const ranked = rankRoster(roster, fitTraits(traits), DEFAULT_WEIGHTINGS);
  const anyoneRanked = checkAnyoneRanked(next.name, ranked);

  if (anyoneRanked.ok) {
    console.log(
      `Next Tournament: ${next.name}. ${ranked.scored.length} of ${roster.length} Players in the roster have a Fit Score resting on the whole Weighting, so the page has a ranking.`,
    );
  } else {
    console.error(anyoneRanked.reason);
    process.exitCode = 1;
  }
}

main()
  .catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  })
  .finally(() => client.end());
