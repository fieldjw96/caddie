// What production is actually doing, when the page will only say 500.
//
// Next masks a server component's exception in production behind an error digest, which is
// the correct default and was also why a completely dead site took most of a day to diagnose:
// the database was populated, the migrations applied, the right commit deployed, and every
// check green, all at once. Nothing could say why.
//
// This route answers that, and is careful about how much it says. It reports the *names* of
// the connection variables that are set and never a value, the host and port it reached and
// never the credentials, and a driver error's code and message with anything credential-shaped
// removed. That is enough to tell a missing variable from a refused connection from an empty
// table, which is the whole question, and not enough to hand anyone a way in.
//
// A healthy connection to a populated database is still not an answer: four outages in six
// weeks left the homepage with no Player rows while this route said `ok: true` throughout,
// because it only ever counted `tournaments` rows. `rankable` below asks the same question the
// page answers, the same way the page answers it, so this route cannot disagree with what a
// reader actually sees.
//
// Having rows is not an answer either. From 23 November the homepage rendered 102 Fit Scores,
// every one resting on 75% of the Weighting, so it showed no numbered ranking and named no
// leader — and this route reported `rankable` throughout, because `checkRankable` counts the
// inputs for a ranking rather than the ranking. So `rankable` now also ranks the roster the page
// would render, under the Weightings a reader sees before touching a slider, and reports how
// many Players that puts in an order.

import { sql } from "drizzle-orm";
import { NextResponse } from "next/server";
import { db } from "../../../db/client";
import { resolveAppDatabaseUrl } from "../../../db/env";
import { DEFAULT_WEIGHTINGS } from "../../../lib/fit";
import { checkAnyoneRanked, checkRankable } from "../../../lib/ingest/rankable";
import { gatherRankabilityData } from "../../../lib/ingest/rankable-query";
import { courseDisplayName } from "../../../lib/courses/match";
import { fitTraits, matchCourse } from "../../../lib/page/data";
import { chooseRankableTournament } from "../../../lib/page/choose-tournament";
import { rankRoster } from "../../../lib/rank-roster";
import { selectRankingInputs } from "../../../lib/ranking-query";
import { upcomingTournaments } from "../../../lib/schedule/next-tournament";

type Database = typeof db;

// A health check that reads a cached answer is not a health check.
export const dynamic = "force-dynamic";

/** The connection variables the app resolves, reported as set or not. Never their values. */
const CONNECTION_VARS = ["DATABASE_URL", "POSTGRES_URL"] as const;

/**
 * Strip anything shaped like a credential out of a driver message before it leaves the server.
 * postgres.js usually does not echo the URL, but "usually" is not a property to rely on when
 * the output is public.
 */
function redact(text: string): string {
  return text
    .replace(/([a-zA-Z][a-zA-Z0-9+.-]*:\/\/)[^:/@\s]+:[^@\s]+@/g, "$1***:***@")
    .replace(/(password=)[^\s&]+/gi, "$1***");
}

/** Host and port only, so a reader can tell pooled from direct without seeing the credentials. */
function endpoint(url: string): string {
  try {
    const u = new URL(url);
    return u.port ? `${u.hostname}:${u.port}` : u.hostname;
  } catch {
    return "unparseable";
  }
}

type RankableState = "rankable" | "unrankable" | "no-next-tournament";

interface RankableSummary {
  state: RankableState;
  /** The Tournament the homepage would render right now, or null once the season has none left. */
  tournament: string | null;
  /** The name the homepage prints (CourseView.displayName), not OpenGolfAPI's course_name. */
  course: string | null;
  courseTraitCount: number;
  anyPlayerHasStrength: boolean;
  /**
   * How many Players this Tournament puts in an order: those whose Fit Score rests on the whole
   * Weighting, counted under `DEFAULT_WEIGHTINGS`. Zero is an outage, however many rows the page
   * renders. Zero for `no-next-tournament`, where there is nothing to rank.
   */
  rankedPlayers: number;
  /** How many have a Fit Score resting on part of the Weighting, and so are not ranked. */
  partialPlayers: number;
  /** Why the homepage's Tournament fails, from whichever check failed, or null when none does. */
  reason: string | null;
  /** Present only when the page fell forward (#154) past this, the true next Tournament. */
  trueNextTournament?: string;
}

/**
 * Whether the Tournament the homepage would actually render can be ranked, and why not when it
 * cannot. Chooses that Tournament the same way `lib/page/load.ts`'s `loadPageData` does after
 * #154 — `upcomingTournaments` then `chooseRankableTournament` — over data
 * `gatherRankabilityData` reads once, and then ranks that Tournament's roster out of
 * `selectRankingInputs`, the same reads the page itself makes, so this can never disagree with
 * the page.
 */
async function rankableSummary(database: Database, now: Date): Promise<RankableSummary> {
  const { schedule, courses, traitCounts, anyPlayerHasStrength } =
    await gatherRankabilityData(database);
  const upcoming = upcomingTournaments(schedule, now);
  if (upcoming.length === 0) {
    return {
      state: "no-next-tournament",
      tournament: null,
      course: null,
      courseTraitCount: 0,
      anyPlayerHasStrength,
      rankedPlayers: 0,
      partialPlayers: 0,
      reason: null,
    };
  }

  const trueNext = upcoming[0]!;
  const { tournament } = chooseRankableTournament(
    upcoming,
    courses,
    traitCounts,
    anyPlayerHasStrength,
  );
  // `upcoming` is not empty, so the walk always answers with one of its Tournaments; this is
  // the type's null case, not a state reachable from here. See lib/page/load.ts.
  const next = tournament!;
  const courseRow = matchCourse(next, courses);
  const courseTraitCount = courseRow === null ? 0 : (traitCounts.get(courseRow.id) ?? 0);
  const result = checkRankable({
    next: { name: next.name, courseName: next.courseName, courseId: courseRow?.id ?? null },
    courseTraitCount,
    anyPlayerHasStrength,
  });

  // The roster this Tournament would actually rank. Read, and ranked, whatever `checkRankable`
  // said: the counts are the point of this object even when something upstream has already
  // failed, and a reason from the first check is the more specific of the two.
  const { roster, traits } = await selectRankingInputs(
    database,
    courseRow?.id ?? null,
    now.toISOString().slice(0, 10),
  );
  const ranked = rankRoster(roster, fitTraits(traits), DEFAULT_WEIGHTINGS);
  const anyoneRanked = checkAnyoneRanked(next.name, ranked);
  const failure = result.ok ? anyoneRanked : result;

  return {
    state: failure.ok ? "rankable" : "unrankable",
    tournament: next.name,
    course: courseRow ? courseDisplayName(next.courseName, courseRow.name) : null,
    courseTraitCount,
    anyPlayerHasStrength,
    rankedPlayers: ranked.scored.length,
    partialPlayers: ranked.partial.length,
    reason: failure.ok ? null : failure.reason,
    // The walk hands back one of `upcoming`'s own elements, so reference equality is exact,
    // unlike comparing names: an edition that recurs under the same name never reaches here.
    ...(next === trueNext ? {} : { trueNextTournament: trueNext.name }),
  };
}

export async function GET() {
  const variables = Object.fromEntries(
    CONNECTION_VARS.map((name) => [name, process.env[name] !== undefined]),
  );

  let url: string;
  try {
    url = resolveAppDatabaseUrl();
  } catch (error) {
    return NextResponse.json(
      {
        ok: false,
        stage: "resolve",
        detail: "No connection string is set in this environment.",
        variables,
        error: redact(error instanceof Error ? error.message : String(error)),
      },
      { status: 503 },
    );
  }

  try {
    const [row] = await db.execute<{ tournaments: number }>(
      sql`select count(*)::int as tournaments from tournaments`,
    );
    const rankable = await rankableSummary(db, new Date());
    return NextResponse.json({
      ok: true,
      stage: "query",
      variables,
      endpoint: endpoint(url),
      tournaments: row?.tournaments ?? 0,
      rankable,
    });
  } catch (error) {
    // The interesting case. A refused connection, a TLS failure, a pooler rejecting a
    // prepared statement and a missing table all land here and all look identical from
    // outside, so the driver's own code is the thing worth surfacing.
    const code =
      typeof error === "object" && error !== null && "code" in error
        ? String((error as { code: unknown }).code)
        : null;
    return NextResponse.json(
      {
        ok: false,
        stage: "query",
        variables,
        endpoint: endpoint(url),
        code,
        error: redact(error instanceof Error ? error.message : String(error)),
      },
      { status: 503 },
    );
  }
}
