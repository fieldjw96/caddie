// @vitest-environment node

import { describe, expect, it } from "vitest";
import type { CourseHole, CourseTee } from "../db/schema";
import augusta from "./opengolfapi/fixtures/augusta-national.detail.json";
import { toCourseRow } from "./opengolfapi/ingest";
import { courseResponse, parse } from "./opengolfapi/schema";
import {
  deriveCourseTraits,
  type CourseFacts,
  type DerivedCourseTrait,
} from "./course-traits";
import type { CourseRow } from "./opengolfapi/ingest";

const tee = (overrides: Partial<CourseTee> = {}): CourseTee => ({
  name: "Black",
  gender: "Male",
  par: 72,
  yardage: 6970,
  rating: 73.5,
  slope: 135,
  ...overrides,
});

const PAR_5_YARDAGES = [550, 530, 520, 500];
const PAR_4_YARDAGES = [450, 440, 430, 420, 410, 400, 390, 380, 370, 360];
const PAR_3_YARDAGES = [220, 210, 200, 190];

/** Eighteen holes: four par 5s, ten par 4s, four par 3s, summing to 6,970 at tee `black`. */
function trustedHoles(): CourseHole[] {
  const spec = [
    ...PAR_5_YARDAGES.map((yardage) => ({ par: 5, yardage })),
    ...PAR_4_YARDAGES.map((yardage) => ({ par: 4, yardage })),
    ...PAR_3_YARDAGES.map((yardage) => ({ par: 3, yardage })),
  ];
  return spec.map((h, i) => ({ number: i + 1, par: h.par, yardages: { black: h.yardage } }));
}

function trustedCourse(overrides: Partial<CourseFacts> = {}): CourseFacts {
  return {
    par: 72,
    publishedYardage: 6970,
    tees: [tee()],
    holes: trustedHoles(),
    holesCheckedTee: "black",
    holesTrusted: true,
    altitude: null,
    ...overrides,
  };
}

const byTrait = (traits: DerivedCourseTrait[], name: string) =>
  traits.find((t) => t.trait === name);

/** The insert-shaped row toCourseRow returns, narrowed to the facts a Trait can be built from. */
function asCourseFacts(row: CourseRow): CourseFacts {
  return {
    par: row.par ?? null,
    publishedYardage: row.publishedYardage ?? null,
    tees: row.tees ?? null,
    holes: row.holes ?? null,
    holesCheckedTee: row.holesCheckedTee ?? null,
    holesTrusted: row.holesTrusted ?? null,
    altitude: row.altitude ?? null,
  };
}

describe("deriveCourseTraits", () => {
  it("derives every Trait for a course with trusted holes", () => {
    const traits = deriveCourseTraits(trustedCourse());
    const names = traits.map((t) => t.trait).sort();

    expect(names).toEqual(
      [
        "length_yards",
        "par",
        "slope_rating_gap",
        "par_3_count",
        "par_4_count",
        "par_5_count",
        "par_5_share",
        "longest_par_4_yards",
        "mean_par_4_yards",
      ].sort(),
    );

    expect(byTrait(traits, "length_yards")).toMatchObject({ value: 6970, unit: "yards" });
    expect(byTrait(traits, "par")).toMatchObject({ value: 72, unit: "strokes" });
    expect(byTrait(traits, "slope_rating_gap")).toMatchObject({
      value: 135 - 73.5,
      unit: "points",
    });
    expect(byTrait(traits, "par_3_count")).toMatchObject({ value: 4, unit: "holes" });
    expect(byTrait(traits, "par_4_count")).toMatchObject({ value: 10, unit: "holes" });
    expect(byTrait(traits, "par_5_count")).toMatchObject({ value: 4, unit: "holes" });
    expect(byTrait(traits, "par_5_share")).toMatchObject({ value: 4 / 18, unit: "share" });
    expect(byTrait(traits, "longest_par_4_yards")).toMatchObject({
      value: 450,
      unit: "yards",
    });
    expect(byTrait(traits, "mean_par_4_yards")).toMatchObject({ value: 405, unit: "yards" });

    for (const t of traits) {
      expect(t.source).toBe("derived");
      expect(t.sourceUrl).toBeNull();
      expect(t.derivation.trim()).not.toBe("");
    }
  });

  it("tags every Trait with whether it came from course-level data, the par check, or trusted hole yardages", () => {
    const traits = deriveCourseTraits(trustedCourse());
    const courseLevelNames = ["length_yards", "par", "slope_rating_gap"];
    const parMixNames = ["par_3_count", "par_4_count", "par_5_count", "par_5_share"];
    const yardageDerivedNames = ["longest_par_4_yards", "mean_par_4_yards"];

    for (const name of courseLevelNames) {
      expect(byTrait(traits, name)?.derivation).toMatch(/course-level/);
    }
    for (const name of parMixNames) {
      expect(byTrait(traits, name)?.derivation).toMatch(/par check/);
    }
    for (const name of yardageDerivedNames) {
      expect(byTrait(traits, name)?.derivation).toMatch(/trusted hole/);
    }
  });

  it("still derives the par mix and par 5 share, but refuses the par-4 lengths, when holes_trusted is false and the pars are sound", () => {
    const traits = deriveCourseTraits(trustedCourse({ holesTrusted: false }));
    const names = traits.map((t) => t.trait).sort();

    expect(names).toEqual(
      [
        "length_yards",
        "par",
        "slope_rating_gap",
        "par_3_count",
        "par_4_count",
        "par_5_count",
        "par_5_share",
      ].sort(),
    );
    expect(byTrait(traits, "par_5_share")).toMatchObject({ value: 4 / 18 });
  });

  it("refuses every hole-derived Trait when holes_trusted has never been checked", () => {
    const traits = deriveCourseTraits(
      trustedCourse({ holesTrusted: null, holes: null, holesCheckedTee: null }),
    );
    const names = traits.map((t) => t.trait).sort();

    expect(names).toEqual(["length_yards", "par", "slope_rating_gap"].sort());
  });

  it("refuses Augusta's par-4 length Traits, whose holes are 1,080 yards short of the card, but still derives its par mix", () => {
    const course = parse(courseResponse, augusta, "fixture");
    const row = toCourseRow(course, "attribution");
    expect(row.holesTrusted).toBe(false);

    const traits = deriveCourseTraits(asCourseFacts(row));
    const names = traits.map((t) => t.trait).sort();
    expect(names).toEqual(
      [
        "length_yards",
        "par",
        "slope_rating_gap",
        "par_3_count",
        "par_4_count",
        "par_5_count",
        "par_5_share",
      ].sort(),
    );
    expect(byTrait(traits, "length_yards")?.value).toBe(7445);
    expect(byTrait(traits, "par_3_count")).toMatchObject({ value: 4 });
    expect(byTrait(traits, "par_4_count")).toMatchObject({ value: 10 });
    expect(byTrait(traits, "par_5_count")).toMatchObject({ value: 4 });
    expect(byTrait(traits, "par_5_share")).toMatchObject({ value: 4 / 18 });
    expect(byTrait(traits, "longest_par_4_yards")).toBeUndefined();
    expect(byTrait(traits, "mean_par_4_yards")).toBeUndefined();
  });

  it("yields the rest, not throwing, when a course has no tee matching the published yardage", () => {
    const traits = deriveCourseTraits(trustedCourse({ tees: [] }));
    expect(byTrait(traits, "slope_rating_gap")).toBeUndefined();
    expect(byTrait(traits, "length_yards")).toBeDefined();
    expect(byTrait(traits, "par_4_count")).toBeDefined();
  });

  it("yields the rest, not throwing, when the championship tee is missing slope or rating", () => {
    const traits = deriveCourseTraits(
      trustedCourse({ tees: [tee({ slope: null }), tee({ rating: null, yardage: 6970 })] }),
    );
    expect(byTrait(traits, "slope_rating_gap")).toBeUndefined();
    expect(byTrait(traits, "length_yards")).toBeDefined();
  });

  describe("slope_rating_gap and its men's championship tee", () => {
    it("reads PGA West's real shape: a rating-less Female row before a rated Male one", () => {
      const female = tee({ gender: "Female", slope: 154, rating: null, yardage: 7300 });
      const male = tee({ gender: "Male", slope: 148, rating: 75.8, yardage: 7300 });
      const traits = deriveCourseTraits(
        trustedCourse({ publishedYardage: 7300, tees: [female, male] }),
      );
      expect(byTrait(traits, "slope_rating_gap")?.value).toBeCloseTo(72.2, 9);
    });

    it("gives the same value with the two rows swapped", () => {
      const female = tee({ gender: "Female", slope: 154, rating: null, yardage: 7300 });
      const male = tee({ gender: "Male", slope: 148, rating: 75.8, yardage: 7300 });
      const traits = deriveCourseTraits(
        trustedCourse({ publishedYardage: 7300, tees: [male, female] }),
      );
      expect(byTrait(traits, "slope_rating_gap")?.value).toBeCloseTo(72.2, 9);
    });

    it("prefers the Male row over a rated Female row that comes first", () => {
      const female = tee({
        name: "Blue",
        gender: "Female",
        slope: 147,
        rating: 79.3,
        yardage: 6739,
      });
      const male = tee({
        name: "Blue",
        gender: "Male",
        slope: 140,
        rating: 73.1,
        yardage: 6739,
      });
      const traits = deriveCourseTraits(
        trustedCourse({ publishedYardage: 6739, tees: [female, male] }),
      );
      expect(byTrait(traits, "slope_rating_gap")?.value).toBeCloseTo(140 - 73.1, 9);
    });

    it("derives no Trait when the only rated row at the published yardage is Female", () => {
      const female = tee({ gender: "Female", slope: 154, rating: 79.6, yardage: 7300 });
      const traits = deriveCourseTraits(
        trustedCourse({ publishedYardage: 7300, tees: [female] }),
      );
      expect(byTrait(traits, "slope_rating_gap")).toBeUndefined();
    });

    it("derives the Trait from a rated tee with no stated gender", () => {
      const unstated = tee({ gender: null, slope: 148, rating: 75.8, yardage: 7300 });
      const traits = deriveCourseTraits(
        trustedCourse({ publishedYardage: 7300, tees: [unstated] }),
      );
      expect(byTrait(traits, "slope_rating_gap")?.value).toBeCloseTo(148 - 75.8, 9);
    });

    it("names the tee's gender as well as its name in the derivation", () => {
      const male = tee({ gender: "Male", slope: 148, rating: 75.8, yardage: 7300 });
      const traits = deriveCourseTraits(
        trustedCourse({ publishedYardage: 7300, tees: [male] }),
      );
      expect(byTrait(traits, "slope_rating_gap")?.derivation).toContain(
        "courses.tees[name=Black,gender=Male].slope, courses.tees[name=Black,gender=Male].rating",
      );
    });
  });

  it("does not crash the mix calculation for a par 3 course, and omits the par-4 length Traits rather than dividing by zero", () => {
    const holes: CourseHole[] = Array.from({ length: 18 }, (_, i) => ({
      number: i + 1,
      par: 3,
      yardages: { black: 180 },
    }));
    const traits = deriveCourseTraits(
      trustedCourse({
        holes,
        publishedYardage: 3240,
        par: 54,
        tees: [tee({ yardage: 3240 })],
      }),
    );

    expect(byTrait(traits, "par_3_count")).toMatchObject({ value: 18 });
    expect(byTrait(traits, "par_4_count")).toMatchObject({ value: 0 });
    expect(byTrait(traits, "par_5_count")).toMatchObject({ value: 0 });
    expect(byTrait(traits, "par_5_share")).toMatchObject({ value: 0 });
    expect(byTrait(traits, "longest_par_4_yards")).toBeUndefined();
    expect(byTrait(traits, "mean_par_4_yards")).toBeUndefined();
    for (const t of traits) expect(Number.isFinite(t.value)).toBe(true);
  });

  it("does not crash the mix calculation for a course with no par 5s", () => {
    // The four par 5s become par 4s instead, keeping 18 holes and the pars summing to par.
    const holes: CourseHole[] = trustedHoles().map((h) =>
      h.par === 5 ? { ...h, par: 4 } : h,
    );
    const traits = deriveCourseTraits(trustedCourse({ holes, par: 68 }));

    expect(byTrait(traits, "par_5_count")).toMatchObject({ value: 0 });
    expect(byTrait(traits, "par_5_share")).toMatchObject({ value: 0 });
    expect(byTrait(traits, "longest_par_4_yards")).toMatchObject({ value: 550 });
  });

  it("omits the par-4 length Traits, rather than computing them from a partial set, when a par 4 is missing a yardage at the checked tee", () => {
    const holes = trustedHoles();
    const firstFour = holes.find((h) => h.par === 4)!;
    firstFour.yardages = {};
    const traits = deriveCourseTraits(trustedCourse({ holes }));

    expect(byTrait(traits, "longest_par_4_yards")).toBeUndefined();
    expect(byTrait(traits, "mean_par_4_yards")).toBeUndefined();
    expect(byTrait(traits, "par_4_count")).toMatchObject({ value: 10 });
  });

  describe("altitude_adjusted_length_yards", () => {
    it("is refused, not guessed at sea level, for a Course with no stored altitude", () => {
      const traits = deriveCourseTraits(trustedCourse({ altitude: null }));
      expect(byTrait(traits, "altitude_adjusted_length_yards")).toBeUndefined();
    });

    it("shortens the published length by 2% per 1,000 feet", () => {
      const traits = deriveCourseTraits(
        trustedCourse({ publishedYardage: 7500, altitude: 5000 }),
      );
      // 10% further at 5,000 feet, so the same carry needs 7500 / 1.10 yards of card.
      expect(byTrait(traits, "altitude_adjusted_length_yards")).toMatchObject({
        value: 7500 / 1.1,
        unit: "yards",
        source: "derived",
      });
    });

    it("is unchanged at sea level", () => {
      const traits = deriveCourseTraits(
        trustedCourse({ publishedYardage: 7500, altitude: 0 }),
      );
      expect(byTrait(traits, "altitude_adjusted_length_yards")).toMatchObject({ value: 7500 });
    });

    it("is refused, not zeroed, for a Course with no published yardage", () => {
      const traits = deriveCourseTraits(
        trustedCourse({ publishedYardage: null, altitude: 5000 }),
      );
      expect(byTrait(traits, "altitude_adjusted_length_yards")).toBeUndefined();
    });

    it("is unaffected by holes_trusted, being course-level data", () => {
      const traits = deriveCourseTraits(
        trustedCourse({ holesTrusted: false, altitude: 5000 }),
      );
      expect(byTrait(traits, "altitude_adjusted_length_yards")).toBeDefined();
    });
  });

  describe("the par check", () => {
    const noParTraits = (traits: DerivedCourseTrait[]) => {
      for (const name of ["par_3_count", "par_4_count", "par_5_count", "par_5_share"]) {
        expect(byTrait(traits, name), name).toBeUndefined();
      }
    };

    it("yields no par Trait for a course with 17 holes", () => {
      const holes = trustedHoles().slice(0, 17);
      const traits = deriveCourseTraits(trustedCourse({ holes }));
      noParTraits(traits);
    });

    it("yields no par Trait for a course with a hole missing its par", () => {
      const holes = trustedHoles();
      const firstHole = holes[0]!;
      holes[0] = { ...firstHole, par: null };
      const traits = deriveCourseTraits(trustedCourse({ holes }));
      noParTraits(traits);
    });

    it("yields no par Trait for a course whose pars sum to 71 against a published 72", () => {
      const holes = trustedHoles();
      const firstPar5 = holes.find((h) => h.par === 5)!;
      firstPar5.par = 4;
      const traits = deriveCourseTraits(trustedCourse({ holes }));
      noParTraits(traits);
    });
  });
});
