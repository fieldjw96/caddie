import { describe, expect, it } from "vitest";
import { DEFAULT_WEIGHTINGS } from "../fit";
import { PLAYERS, TRUSTED_TRAITS } from "../page/fixtures";
import { fitTraits } from "../page/data";
import { rankRoster } from "../rank-roster";
import { checkAnyoneRanked, checkRankable, type RankableInput } from "./rankable";

const matched: RankableInput["next"] = {
  name: "The Players Championship",
  courseName: "TPC Sawgrass",
  courseId: 7,
};

describe("checkRankable", () => {
  it("passes when no next Tournament is scheduled", () => {
    expect(
      checkRankable({ next: null, courseTraitCount: 0, anyPlayerHasStrength: false }),
    ).toEqual({ ok: true });
  });

  it("passes when the next Tournament's Course has a Trait and the roster has a Strength", () => {
    expect(
      checkRankable({ next: matched, courseTraitCount: 1, anyPlayerHasStrength: true }),
    ).toEqual({ ok: true });
  });

  it("fails, naming the Tournament and the schedule's own Course name, when no `courses` row is matched", () => {
    const result = checkRankable({
      next: {
        name: "Baycurrent Classic",
        courseName: "Accordia Golf Narashino C.C.",
        courseId: null,
      },
      courseTraitCount: 0,
      anyPlayerHasStrength: true,
    });
    expect(result.ok).toBe(false);
    if (result.ok) throw new Error("expected a failure");
    expect(result.reason).toContain("Baycurrent Classic");
    expect(result.reason).toContain("Accordia Golf Narashino C.C.");
    expect(result.reason).toContain("zero Player rows");
  });

  it("still names the Tournament when the schedule recorded no Course name at all", () => {
    const result = checkRankable({
      next: { name: "Open de Something", courseName: null, courseId: null },
      courseTraitCount: 0,
      anyPlayerHasStrength: true,
    });
    expect(result.ok).toBe(false);
    if (result.ok) throw new Error("expected a failure");
    expect(result.reason).toContain("Open de Something");
    expect(result.reason).not.toContain("null");
  });

  it("fails when the matched Course has no Course Trait", () => {
    const result = checkRankable({
      next: matched,
      courseTraitCount: 0,
      anyPlayerHasStrength: true,
    });
    expect(result.ok).toBe(false);
    if (result.ok) throw new Error("expected a failure");
    expect(result.reason).toContain("The Players Championship");
    expect(result.reason).toContain("no Course Trait");
  });

  it("fails when no Player has any Strength", () => {
    const result = checkRankable({
      next: matched,
      courseTraitCount: 3,
      anyPlayerHasStrength: false,
    });
    expect(result.ok).toBe(false);
    if (result.ok) throw new Error("expected a failure");
    expect(result.reason).toContain("No Player has any Strength");
  });
});

// The groups the page itself ranks, built by lib/rank-roster.ts from the same fixtures
// app/ranking.tsx's tests render, so a reason here is a reason about a real page.
const groupsFor = (traits: typeof TRUSTED_TRAITS, roster = PLAYERS) =>
  rankRoster(roster, fitTraits(traits), DEFAULT_WEIGHTINGS);

const withoutSlope = Object.fromEntries(
  Object.entries(TRUSTED_TRAITS).filter(([trait]) => trait !== "slope_rating_gap"),
);

describe("checkAnyoneRanked", () => {
  it("passes when at least one Player's Fit Score rests on the whole Weighting", () => {
    const groups = groupsFor(TRUSTED_TRAITS);
    expect(groups.scored.length).toBeGreaterThanOrEqual(1);
    expect(checkAnyoneRanked("Arnold Palmer Invitational", groups)).toEqual({ ok: true });
  });

  // PGA West from 23 November: every input `checkRankable` asks for, and still no ranking,
  // because one Trait carrying a quarter of the declared Weighting has no stored value.
  it("fails a Course missing a weighted Trait, naming that Trait and the partial count", () => {
    const groups = groupsFor(withoutSlope);
    expect(groups.scored).toHaveLength(0);
    expect(groups.partial.length).toBeGreaterThanOrEqual(1);

    const result = checkAnyoneRanked("American Express", groups);
    expect(result.ok).toBe(false);
    if (result.ok) throw new Error("expected a failure");
    expect(result.reason).toContain("American Express");
    expect(result.reason).toContain("slope_rating_gap");
    expect(result.reason).toContain(`${groups.partial.length} Players rest on part of it`);
    expect(result.reason).toContain("no numbered ranking");
  });

  it("fails, and does not name a Trait, when the Course has every weighted Trait but no Player is ranked", () => {
    // Only the Player with too few results for any Strength, so nobody has a Fit Score and the
    // gap is in the records rather than in the Course.
    const dunn = PLAYERS.filter((p) => p.skill?.value == null && p.consistency?.value == null);
    const groups = groupsFor(TRUSTED_TRAITS, dunn);
    expect(groups.scored).toHaveLength(0);
    expect(groups.partial).toHaveLength(0);
    expect(groups.unscored.length).toBeGreaterThanOrEqual(1);

    const result = checkAnyoneRanked("The Players Championship", groups);
    expect(result.ok).toBe(false);
    if (result.ok) throw new Error("expected a failure");
    expect(result.reason).toContain("The Players Championship");
    expect(result.reason).toContain("0 Players rest on part of it");
    expect(result.reason).toContain("derive:strengths");
    expect(result.reason).not.toContain("slope_rating_gap");
  });

  // With nobody on the roster there is no Fit Score to read a Course's gaps off, so the reason
  // says that rather than vouching for the Course's Traits on no evidence.
  it("fails an empty roster, and blames no Trait and no record for it", () => {
    const result = checkAnyoneRanked("Sony Open in Hawaii", groupsFor(TRUSTED_TRAITS, []));
    expect(result.ok).toBe(false);
    if (result.ok) throw new Error("expected a failure");
    expect(result.reason).toContain("Sony Open in Hawaii");
    expect(result.reason).toContain("0 Players rest on part of it");
    expect(result.reason).toContain("The roster is empty");
    expect(result.reason).not.toContain("every Trait the default Weightings count");
  });
});
