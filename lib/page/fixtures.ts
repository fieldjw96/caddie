// Stored rows for the page's tests: one Course whose holes are trusted, and Augusta, whose
// OpenGolfAPI holes are the member tees, 1,080 yards short of its card.

import type { CourseView, PlayerView, StoredTraits } from "./data";

export const TRUSTED_COURSE: CourseView = {
  name: "Bay Hill Club and Lodge",
  displayName: "Bay Hill Club and Lodge",
  source: "opengolfapi",
  architect: "Dick Wilson",
  sourceUrl: "https://api.opengolfapi.org/v1/courses/1",
  attribution: "Course data from OpenGolfAPI, ODbL 1.0",
  holesSource: null,
  holesSourceUrl: null,
  holesTrusted: true,
  holesCheckedTee: "championship",
  holesYardageSum: 7466,
  holesYardageDifference: 0,
  publishedYardage: 7466,
  championshipTee: { status: "matched", name: "championship", slope: 150, rating: 77.1 },
  altitude: 105,
  altitudeSource: "wikipedia",
  elevationSourceUrl: null,
  greenSurface: "Bermuda",
  courseFactsSourceUrl: "https://en.wikipedia.org/w/index.php?title=Bay_Hill&oldid=1",
};

export const TRUSTED_TRAITS: StoredTraits = {
  length_yards: { value: 7466, unit: "yards" },
  par: { value: 72, unit: "strokes" },
  par_3_count: { value: 4, unit: "holes" },
  par_4_count: { value: 10, unit: "holes" },
  par_5_count: { value: 4, unit: "holes" },
  par_5_share: { value: 4 / 18, unit: "share" },
  mean_par_4_yards: { value: 452.4, unit: "yards" },
  longest_par_4_yards: { value: 510, unit: "yards" },
  slope_rating_gap: { value: 72.9, unit: "points" },
  altitude_adjusted_length_yards: { value: 7450, unit: "yards" },
};

export const UNTRUSTED_COURSE: CourseView = {
  ...TRUSTED_COURSE,
  name: "Augusta National Golf Club",
  displayName: "Augusta National Golf Club",
  holesSource: null,
  holesSourceUrl: null,
  holesTrusted: false,
  holesCheckedTee: "member",
  holesYardageSum: 6475,
  holesYardageDifference: -1080,
  publishedYardage: 7555,
};

export const UNTRUSTED_TRAITS: StoredTraits = {
  length_yards: { value: 7555, unit: "yards" },
  par: { value: 72, unit: "strokes" },
  slope_rating_gap: { value: 60.8, unit: "points" },
};

/**
 * Augusta's par mix and par 5 share: derived even though its holes are untrusted, because its
 * pars are right even though its member-tee yardages are not.
 */
export const UNTRUSTED_TRAITS_WITH_PAR_MIX: StoredTraits = {
  ...UNTRUSTED_TRAITS,
  par_3_count: { value: 4, unit: "holes" },
  par_4_count: { value: 10, unit: "holes" },
  par_5_count: { value: 4, unit: "holes" },
  par_5_share: { value: 4 / 18, unit: "share" },
};

/**
 * Yokohama Country Club, as a Course created from the Baycurrent Classic's own Wikipedia
 * article because OpenGolfAPI's only hit for it is a driving range: a name, a par and a
 * published total, and nothing else. No tees, so no Slope or Rating; no holes, so no card and
 * no hole check to report the working of.
 */
export const ARTICLE_COURSE: CourseView = {
  name: "Yokohama Country Club",
  displayName: "Yokohama Country Club",
  source: "wikipedia",
  architect: null,
  sourceUrl: "https://en.wikipedia.org/w/index.php?title=Baycurrent_Classic&oldid=1378612509",
  attribution:
    "Course facts from the English Wikipedia article on the Baycurrent Classic, CC BY-SA 4.0",
  holesSource: null,
  holesSourceUrl: null,
  holesTrusted: null,
  holesCheckedTee: null,
  holesYardageSum: null,
  holesYardageDifference: null,
  publishedYardage: 7315,
  championshipTee: { status: "no-matching-tee" },
  altitude: null,
  altitudeSource: null,
  elevationSourceUrl: null,
  greenSurface: null,
  courseFactsSourceUrl: null,
};

/** The two Traits such a Course supports, both course-level, both enough for a Fit Score. */
export const ARTICLE_TRAITS: StoredTraits = {
  length_yards: { value: 7315, unit: "yards" },
  par: { value: 71, unit: "strokes" },
};

const strength = (value: number | null, sampleSize: number) => ({ value, sampleSize });

/**
 * Three Players with a Fit Score and one without. Ahead on Skill, Clark leads on the declared
 * Weightings, which lean on the Traits that call for Skill; Baker, ahead on Low rounds, leads
 * once only the par 5 share counts. Adams has Skill but too few events for Consistency or Low
 * rounds, so two of Adams's contributions are "no record". Dunn has too few results for
 * anything. Form is shown beside the Fit Score and counts in none of it: Adams's is strong.
 */
export const PLAYERS: PlayerView[] = [
  {
    id: 1,
    name: "Alex Adams",
    country: "England",
    skill: strength(0.6, 8),
    consistency: strength(null, 3),
    lowRounds: strength(null, 3),
    form: strength(0.99, 6),
    venueRecord: null,
  },
  {
    id: 2,
    name: "Blair Baker",
    country: "United States",
    skill: strength(0.55, 9),
    consistency: strength(0.5, 6),
    lowRounds: strength(0.95, 6),
    form: strength(0.4, 6),
    venueRecord: strength(null, 1),
  },
  {
    id: 3,
    name: "Casey Clark",
    country: null,
    skill: strength(0.9, 12),
    consistency: strength(0.5, 7),
    lowRounds: strength(0.5, 7),
    form: strength(0.5, 5),
    venueRecord: strength(0.8, 5),
  },
  {
    id: 4,
    name: "Drew Dunn",
    country: "Australia",
    skill: strength(null, 2),
    consistency: strength(null, 1),
    lowRounds: strength(null, 1),
    form: strength(null, 0),
    venueRecord: null,
  },
];
