// `/api/health`'s own database reads are stubbed here: this suite runs under `npm run test`,
// which has no Postgres to talk to, so `db/client.ts`, `lib/ingest/rankable-query.ts` and
// `lib/ranking-query.ts` are replaced with readers this file controls. What stays real is
// everything pure on top — `upcomingTournaments`, `chooseRankableTournament`, `checkRankable`,
// `rankRoster` and `checkAnyoneRanked` — so a wrong `rankable` object here is a wrong one in
// production, not an artifact of the stub.

import { afterEach, describe, expect, it, vi } from "vitest";
import type { StoredTraits } from "../../../lib/page/data";
import { PLAYERS, TRUSTED_TRAITS } from "../../../lib/page/fixtures";
import { courseDisplayName } from "../../../lib/courses/match";

const DUMMY_URL = "postgres://health_user:health_password@localhost:5432/none";

vi.mock("../../../db/client", () => ({
  db: { execute: vi.fn() },
}));

vi.mock("../../../lib/ingest/rankable-query", () => ({
  gatherRankabilityData: vi.fn(),
}));

vi.mock("../../../lib/ranking-query", () => ({
  selectRankingInputs: vi.fn(),
}));

import { db } from "../../../db/client";
import { gatherRankabilityData } from "../../../lib/ingest/rankable-query";
import { selectRankingInputs } from "../../../lib/ranking-query";
import { GET } from "./route";

const execute = vi.mocked(db.execute);
const gather = vi.mocked(gatherRankabilityData);
const rankingInputs = vi.mocked(selectRankingInputs);

/**
 * The roster and Course Traits the page would read. The fixtures rank two of their four
 * Players on the declared Weightings, so a test says which Course it is ranking them at and
 * the real `rankRoster` decides the rest.
 */
function mockRankingInputs(traits: StoredTraits, roster = PLAYERS): void {
  rankingInputs.mockResolvedValue({ roster, traits });
}

/** `TRUSTED_TRAITS` minus one Trait, which is what a Course missing it stores. */
function without(trait: string): StoredTraits {
  return Object.fromEntries(Object.entries(TRUSTED_TRAITS).filter(([name]) => name !== trait));
}

/** `db.execute`'s real return type carries postgres.js's result metadata; the route reads
 * only the one row, so the stub only needs to shrug that off. */
function mockTournamentsCount(tournaments: number): void {
  execute.mockResolvedValue([{ tournaments }] as unknown as Awaited<
    ReturnType<typeof db.execute>
  >);
}

// Far enough out that `upcomingTournaments` treats it as upcoming no matter when this runs.
const START = "9999-06-18";
const END = "9999-06-21";

const COURSE = { id: 1, name: "TPC Sawgrass" };

afterEach(() => {
  delete process.env.DATABASE_URL;
  delete process.env.POSTGRES_URL;
  vi.clearAllMocks();
});

describe("GET /api/health", () => {
  it("reports rankable when the homepage's Tournament has a Course Trait and a Strength", async () => {
    process.env.DATABASE_URL = DUMMY_URL;
    mockTournamentsCount(12);
    gather.mockResolvedValue({
      schedule: [
        {
          name: "The Players Championship",
          startDate: START,
          endDate: END,
          courseName: COURSE.name,
          courseId: COURSE.id,
          sourceUrl: "https://en.wikipedia.org/wiki/The_Players_Championship",
        },
      ],
      courses: [COURSE],
      traitCounts: new Map([[COURSE.id, 9]]),
      anyPlayerHasStrength: true,
    });
    mockRankingInputs(TRUSTED_TRAITS);

    const body = await (await GET()).json();

    expect(body.ok).toBe(true);
    expect(body.rankable).toEqual({
      state: "rankable",
      tournament: "The Players Championship",
      course: COURSE.name,
      courseTraitCount: 9,
      anyPlayerHasStrength: true,
      rankedPlayers: 2,
      partialPlayers: 1,
      reason: null,
    });
  });

  // Production from 23 November: a matched Course with Traits, a roster with Strengths, every
  // input `checkRankable` asks for, and not one Player in an order, because the Course had no
  // stored `slope_rating_gap` and that Trait carries a quarter of the declared Weighting.
  it("reports unrankable when the Course is missing a weighted Trait, so nobody is ranked", async () => {
    process.env.DATABASE_URL = DUMMY_URL;
    mockTournamentsCount(12);
    gather.mockResolvedValue({
      schedule: [
        {
          name: "American Express",
          startDate: START,
          endDate: END,
          courseName: COURSE.name,
          courseId: COURSE.id,
          sourceUrl: null,
        },
      ],
      courses: [COURSE],
      traitCounts: new Map([[COURSE.id, 8]]),
      anyPlayerHasStrength: true,
    });
    mockRankingInputs(without("slope_rating_gap"));

    const body = await (await GET()).json();

    expect(body.ok).toBe(true);
    expect(body.rankable.state).toBe("unrankable");
    expect(body.rankable.tournament).toBe("American Express");
    expect(body.rankable.rankedPlayers).toBe(0);
    expect(body.rankable.partialPlayers).toBeGreaterThan(0);
    expect(body.rankable.reason).toContain("American Express");
    expect(body.rankable.reason).toContain("slope_rating_gap");
  });

  it("reports unrankable with checkRankable's own reason when nothing in the schedule passes", async () => {
    process.env.DATABASE_URL = DUMMY_URL;
    mockTournamentsCount(3);
    gather.mockResolvedValue({
      schedule: [
        {
          name: "Baycurrent Classic",
          startDate: START,
          endDate: END,
          courseName: "Accordia Golf Narashino C.C.",
          courseId: null,
          sourceUrl: null,
        },
      ],
      courses: [],
      traitCounts: new Map(),
      anyPlayerHasStrength: true,
    });
    // No matched Course, so the page would read no Course Trait at all.
    mockRankingInputs({});

    const body = await (await GET()).json();

    expect(body.ok).toBe(true);
    expect(body.rankable.state).toBe("unrankable");
    expect(body.rankable.tournament).toBe("Baycurrent Classic");
    expect(body.rankable.course).toBeNull();
    expect(body.rankable.reason).toContain("Baycurrent Classic");
    expect(body.rankable.reason).toContain("zero Player rows");
  });

  it("names the true next Tournament when the page falls forward past it", async () => {
    process.env.DATABASE_URL = DUMMY_URL;
    mockTournamentsCount(4);
    const RANKABLE_COURSE = { id: 2, name: "Seaside At Sea Island Golf Club" };
    gather.mockResolvedValue({
      schedule: [
        {
          name: "Butterfield Bermuda Championship",
          startDate: START,
          endDate: END,
          courseName: "Port Royal Golf Course",
          courseId: null,
          sourceUrl: null,
        },
        {
          name: "RSM Classic",
          startDate: END,
          endDate: "9999-06-28",
          courseName: RANKABLE_COURSE.name,
          courseId: RANKABLE_COURSE.id,
          sourceUrl: null,
        },
      ],
      courses: [RANKABLE_COURSE],
      traitCounts: new Map([[RANKABLE_COURSE.id, 5]]),
      anyPlayerHasStrength: true,
    });
    mockRankingInputs(TRUSTED_TRAITS);

    const body = await (await GET()).json();

    expect(body.rankable.state).toBe("rankable");
    expect(body.rankable.tournament).toBe("RSM Classic");
    expect(body.rankable.rankedPlayers).toBeGreaterThan(0);
    expect(body.rankable.trueNextTournament).toBe("Butterfield Bermuda Championship");
  });

  it("reports no-next-tournament, distinctly from an unrankable one, for an empty schedule", async () => {
    process.env.DATABASE_URL = DUMMY_URL;
    mockTournamentsCount(0);
    gather.mockResolvedValue({
      schedule: [],
      courses: [],
      traitCounts: new Map(),
      anyPlayerHasStrength: false,
    });

    const body = await (await GET()).json();

    expect(body.ok).toBe(true);
    expect(body.rankable).toEqual({
      state: "no-next-tournament",
      tournament: null,
      course: null,
      courseTraitCount: 0,
      anyPlayerHasStrength: false,
      rankedPlayers: 0,
      partialPlayers: 0,
      reason: null,
    });
    // Nothing to rank, so the page's own reads are never made.
    expect(rankingInputs).not.toHaveBeenCalled();
  });

  it("never leaks the connection string, a credential, or DATABASE_URL/POSTGRES_URL's value", async () => {
    process.env.DATABASE_URL = DUMMY_URL;
    mockTournamentsCount(1);
    gather.mockResolvedValue({
      schedule: [],
      courses: [],
      traitCounts: new Map(),
      anyPlayerHasStrength: false,
    });

    const text = JSON.stringify(await (await GET()).json());

    expect(text).not.toContain(DUMMY_URL);
    expect(text).not.toContain("health_password");
    expect(text).not.toContain(process.env.DATABASE_URL);
  });

  it("reports the display name when a multi-course schedule resolves to one Course", async () => {
    process.env.DATABASE_URL = DUMMY_URL;
    mockTournamentsCount(1);
    const pga_west_course = { id: 1, name: "The Stadium Course At Pga West" };
    const courseName =
      "La Quinta Country Club, PGA West, (Stadium Course), (Nicklaus Tournament Course)";
    gather.mockResolvedValue({
      schedule: [
        {
          name: "The Players Championship",
          startDate: START,
          endDate: END,
          courseName,
          courseId: pga_west_course.id,
          sourceUrl: "https://en.wikipedia.org/wiki/The_Players_Championship",
        },
      ],
      courses: [pga_west_course],
      traitCounts: new Map([[pga_west_course.id, 9]]),
      anyPlayerHasStrength: true,
    });
    mockRankingInputs(TRUSTED_TRAITS);

    const body = await (await GET()).json();

    expect(body.ok).toBe(true);
    expect(body.rankable.course).toBe("PGA West Stadium Course");
    expect(body.rankable.course).toBe(courseDisplayName(courseName, pga_west_course.name));
  });

  it("falls back to the stored name when a multi-course schedule cannot be resolved", async () => {
    process.env.DATABASE_URL = DUMMY_URL;
    mockTournamentsCount(1);
    const ambiguous_course = { id: 3, name: "Some Course Name" };
    const courseName = "Club A, (Course 1), (Course 2)";
    gather.mockResolvedValue({
      schedule: [
        {
          name: "Some Tournament",
          startDate: START,
          endDate: END,
          courseName,
          courseId: ambiguous_course.id,
          sourceUrl: null,
        },
      ],
      courses: [ambiguous_course],
      traitCounts: new Map([[ambiguous_course.id, 5]]),
      anyPlayerHasStrength: true,
    });
    mockRankingInputs(TRUSTED_TRAITS);

    const body = await (await GET()).json();

    expect(body.ok).toBe(true);
    expect(body.rankable.course).toBe("Some Course Name");
    expect(body.rankable.course).toBe(courseDisplayName(courseName, ambiguous_course.name));
  });
});
