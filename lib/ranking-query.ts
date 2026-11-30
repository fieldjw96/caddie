// The database reads behind a ranking: the roster the page ranks, with every Strength a row
// shows, and one Course's stored Course Traits.
//
// Three callers need exactly this. lib/page/load.ts renders it; app/api/health/route.ts and
// scripts/ingest-rankable.ts ask whether it ranks anybody. A second copy of these queries is a
// second place a check could disagree with the page, which is how production came to serve 102
// unranked rows for six days under three green checks.
//
// No `server-only` here, unlike lib/page/load.ts: scripts/ingest-rankable.ts runs under tsx and
// would refuse to load this module if there were. db/client.ts is imported for its type alone,
// which is erased, so nothing here opens a connection — the caller hands its own handle in.
// This file is the one place `selectRoster` is called.

import { eq, inArray } from "drizzle-orm";
import type { db as appDb } from "../db/client";
import { courseTraits, players, playerStrengths, results, tournaments } from "../db/schema";
import type { PlayerView, StoredTraits, StrengthView } from "./page/data";
import { selectRoster } from "./roster";
import { strengthKey } from "./strengths/store";

type Database = typeof appDb;

export interface RankingInputs {
  /** The roster, by name: a tie in the ranking keeps its given order, so it reads alphabetically. */
  roster: PlayerView[];
  /** Every Course Trait stored for `courseId`, by name. Empty when there is no Course. */
  traits: StoredTraits;
}

/**
 * The roster as of `asOf` (`YYYY-MM-DD`) with its Strengths, and `courseId`'s stored Traits.
 *
 * `venueRecord` is read for `courseId` and is null when there is no Course; `form` and
 * `venueRecord` are shown beside a Fit Score and counted in none of it, so a caller that only
 * wants to know who is ranked can ignore both. See lib/roster.ts for which Players the roster
 * holds and docs/adr/0002 for why it is a roster rather than a Field.
 */
export async function selectRankingInputs(
  database: Database,
  courseId: number | null,
  asOf: string,
): Promise<RankingInputs> {
  const venueKey = courseId === null ? null : strengthKey("venue_record", courseId);
  const keys = [
    "skill",
    "consistency",
    "low_rounds",
    "form",
    ...(venueKey === null ? [] : [venueKey]),
  ];

  const [playerRows, strengthRows, rosterResultRows, traitRows] = await Promise.all([
    database
      .select({ id: players.id, name: players.name, country: players.country })
      .from(players),
    database
      .select({
        playerId: playerStrengths.playerId,
        strength: playerStrengths.strength,
        value: playerStrengths.value,
        sampleSize: playerStrengths.sampleSize,
      })
      .from(playerStrengths)
      .where(inArray(playerStrengths.strength, keys)),
    database
      .select({ playerId: results.playerId, endDate: tournaments.endDate })
      .from(results)
      .innerJoin(tournaments, eq(results.tournamentId, tournaments.id)),
    courseId === null
      ? Promise.resolve([])
      : database
          .select({
            trait: courseTraits.trait,
            value: courseTraits.value,
            unit: courseTraits.unit,
          })
          .from(courseTraits)
          .where(eq(courseTraits.courseId, courseId)),
  ]);

  const strengths = new Map<string, StrengthView>();
  for (const s of strengthRows) {
    strengths.set(`${s.playerId}|${s.strength}`, { value: s.value, sampleSize: s.sampleSize });
  }
  const get = (id: number, key: string | null) =>
    key === null ? null : (strengths.get(`${id}|${key}`) ?? null);

  return {
    // By name, so the Players with no record read as a list and a tie in the ranking, which
    // keeps the order it was given, is alphabetical rather than arbitrary.
    roster: selectRoster(playerRows, rosterResultRows, asOf)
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
    traits: Object.fromEntries(
      traitRows.map((t) => [t.trait, { value: t.value, unit: t.unit }]),
    ),
  };
}
