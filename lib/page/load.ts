// Reads what the page shows out of Postgres, and nothing else. Which Tournament the page is
// about is decided by the pure `upcomingTournaments` and `chooseRankableTournament`, handed
// every stored Tournament, rather than by a query that would reimplement either; everything
// else is shaped by lib/page/data.ts.
//
// The database client is imported inside the function rather than at the top: db/client.ts
// refuses to load without DATABASE_URL, and `next build` loads this module while collecting
// routes, when no database is there to talk to.

import "server-only";
import { count, eq, inArray, isNotNull, max } from "drizzle-orm";
import {
  courses,
  courseTraits,
  players,
  playerStrengths,
  results,
  tournaments,
  type CourseTee,
} from "../../db/schema";
import { pickChampionshipTee } from "../championship-tee";
import { courseDisplayName } from "../courses/match";
import { selectRoster } from "../roster";
import { upcomingTournaments } from "../schedule/next-tournament";
import { strengthKey } from "../strengths/store";
import { chooseRankableTournament } from "./choose-tournament";
import {
  classifyCoverageEditions,
  matchCourse,
  type ChampionshipTeeView,
  type CourseView,
  type PageData,
  type StrengthView,
} from "./data";

function championshipTeeView(
  tees: CourseTee[] | null,
  published: number | null,
): ChampionshipTeeView {
  const result = pickChampionshipTee(tees, published);
  if (result.status === "matched") {
    return {
      status: "matched",
      name: result.tee.name,
      slope: result.tee.slope,
      rating: result.tee.rating,
    };
  }
  if (result.status === "no-rated-tee") {
    return { status: "no-rated-tee", matchingTeeNames: result.matchingTeeNames };
  }
  return { status: "no-matching-tee" };
}

/**
 * Everything the page shows, or null when no Tournament is scheduled from `now` onwards. The
 * Tournament is the soonest one that can actually be ranked, with the ones skipped to reach it
 * named in `skipped`; see lib/page/choose-tournament.ts.
 */
export async function loadPageData(now: Date): Promise<PageData | null> {
  const { db } = await import("../../db/client");
  const asOf = now.toISOString().slice(0, 10);

  const schedule = await db
    .select({
      id: tournaments.id,
      name: tournaments.name,
      season: tournaments.season,
      startDate: tournaments.startDate,
      endDate: tournaments.endDate,
      courseName: tournaments.courseName,
      courseId: tournaments.courseId,
      location: tournaments.location,
      sourceUrl: tournaments.sourceUrl,
    })
    .from(tournaments);
  const upcoming = upcomingTournaments(schedule, now);
  if (upcoming.length === 0) return null;

  // Everything the walk needs, in three queries however many candidates it examines: the
  // Courses once, every Course's Trait count in one grouped query, and whether a Strength
  // exists at all. A per-candidate query here would make a thin autumn swing expensive.
  const [allCourses, traitCountRows, strengthProbe] = await Promise.all([
    db.select().from(courses),
    db
      .select({ courseId: courseTraits.courseId, traits: count() })
      .from(courseTraits)
      .groupBy(courseTraits.courseId),
    db
      .select({ playerId: playerStrengths.playerId })
      .from(playerStrengths)
      .where(isNotNull(playerStrengths.value))
      .limit(1),
  ]);
  const { tournament: next, skipped } = chooseRankableTournament(
    upcoming,
    allCourses,
    new Map(traitCountRows.map((r) => [r.courseId, r.traits])),
    strengthProbe.length > 0,
  );
  // `upcoming` is not empty, so the walk always answers with one of its Tournaments; this is
  // the type's null case, not a state reachable from here.
  if (next === null) return null;

  const courseRow = matchCourse(next, allCourses);

  const traitRows =
    courseRow === null
      ? []
      : await db
          .select({
            trait: courseTraits.trait,
            value: courseTraits.value,
            unit: courseTraits.unit,
          })
          .from(courseTraits)
          .where(eq(courseTraits.courseId, courseRow.id));

  const venueKey = courseRow === null ? null : strengthKey("venue_record", courseRow.id);
  const keys = [
    "skill",
    "consistency",
    "low_rounds",
    "form",
    ...(venueKey === null ? [] : [venueKey]),
  ];
  const [playerRows, strengthRows, rosterResultRows, strengthsDerivedRows, resultsReadRows] =
    await Promise.all([
      db
        .select({ id: players.id, name: players.name, country: players.country })
        .from(players),
      db
        .select({
          playerId: playerStrengths.playerId,
          strength: playerStrengths.strength,
          value: playerStrengths.value,
          sampleSize: playerStrengths.sampleSize,
        })
        .from(playerStrengths)
        .where(inArray(playerStrengths.strength, keys)),
      db
        .select({ playerId: results.playerId, endDate: tournaments.endDate })
        .from(results)
        .innerJoin(tournaments, eq(results.tournamentId, tournaments.id)),
      db.select({ recordedAt: max(playerStrengths.recordedAt) }).from(playerStrengths),
      db.select({ recordedAt: max(results.recordedAt) }).from(results),
    ]);
  const strengthsDerivedAt = strengthsDerivedRows[0]?.recordedAt?.toISOString() ?? null;
  const resultsReadAt = resultsReadRows[0]?.recordedAt?.toISOString() ?? null;

  const strengths = new Map<string, StrengthView>();
  for (const s of strengthRows) {
    strengths.set(`${s.playerId}|${s.strength}`, { value: s.value, sampleSize: s.sampleSize });
  }
  const get = (id: number, key: string | null) =>
    key === null ? null : (strengths.get(`${id}|${key}`) ?? null);

  const coverageRows = await db
    .select({
      name: tournaments.name,
      season: tournaments.season,
      startDate: tournaments.startDate,
      basis: results.basis,
    })
    .from(results)
    .innerJoin(tournaments, eq(results.tournamentId, tournaments.id))
    .groupBy(tournaments.name, tournaments.season, tournaments.startDate, results.basis)
    .orderBy(tournaments.startDate);

  const { leaderboardEvents, standingsEvents } = classifyCoverageEditions(coverageRows);

  const course: CourseView | null =
    courseRow === null
      ? null
      : {
          name: courseRow.name,
          displayName: courseDisplayName(next.courseName, courseRow.name),
          source: courseRow.source,
          architect: courseRow.architect,
          sourceUrl: courseRow.sourceUrl,
          attribution: courseRow.attribution,
          holesSource: courseRow.holesSource,
          holesSourceUrl: courseRow.holesSourceUrl,
          holesTrusted: courseRow.holesTrusted,
          holesCheckedTee: courseRow.holesCheckedTee,
          holesYardageSum: courseRow.holesYardageSum,
          holesYardageDifference: courseRow.holesYardageDifference,
          publishedYardage: courseRow.publishedYardage,
          championshipTee: championshipTeeView(courseRow.tees, courseRow.publishedYardage),
          altitude: courseRow.altitude,
          altitudeSource: courseRow.altitudeSource,
          elevationSourceUrl:
            courseRow.altitudeSource === "copernicus" ? courseRow.altitudeSourceUrl : null,
          greenSurface: courseRow.greenSurface,
          courseFactsSourceUrl:
            courseRow.altitudeSource === "wikipedia"
              ? courseRow.altitudeSourceUrl
              : courseRow.greenSurfaceSourceUrl,
        };

  return {
    tournament: {
      name: next.name,
      season: next.season,
      startDate: next.startDate,
      endDate: next.endDate,
      courseName: next.courseName,
      location: next.location,
      sourceUrl: next.sourceUrl,
    },
    skipped,
    course,
    traits: Object.fromEntries(
      traitRows.map((t) => [t.trait, { value: t.value, unit: t.unit }]),
    ),
    // By name, so the Players with no record read as a list and a tie in the ranking, which
    // keeps the order it was given, is alphabetical rather than arbitrary.
    players: selectRoster(playerRows, rosterResultRows, asOf)
      .sort((a, b) => a.name.localeCompare(b.name, "en"))
      .map((p) => ({
        id: p.id,
        name: p.name,
        country: p.country,
        skill: get(p.id, "skill"),
        consistency: get(p.id, "consistency"),
        lowRounds: get(p.id, "low_rounds"),
        form: get(p.id, "form"),
        venueRecord: get(p.id, venueKey),
      })),
    coverage: {
      seasons: [...new Set(coverageRows.map((r) => r.season))].sort((a, b) => a - b),
      leaderboardEvents,
      standingsEvents,
    },
    strengthsDerivedAt,
    resultsReadAt,
  };
}
