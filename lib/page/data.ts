// What the page shows, as plain data, and the pure arithmetic that turns stored rows into it.
// No database, no network, no clock: lib/page/load.ts reads the rows and hands them here, so
// every gap the page discloses is testable against a fixture. See docs/adr/0002 for why the
// gaps are shown rather than hidden: the product's claim is that it shows its working.

import type { Source } from "../../db/schema";
import { declaredFor, scheduledCourses } from "../courses/match";
import type { FitCourseTraits, FitTraitName } from "../fit";

/** One Strength as the page shows it: the value, and always the sample it rests on. */
export interface StrengthView {
  /** 0 to 1, or null when the sample is below the minimum: shown as "no record". */
  value: number | null;
  sampleSize: number;
}

/** One Player on the assumed Roster, with just what the ranking needs. */
export interface PlayerView {
  id: number;
  name: string;
  country: string | null;
  skill: StrengthView | null;
  consistency: StrengthView | null;
  lowRounds: StrengthView | null;
  /** How the Player has done lately: shown beside the Fit Score, never inside it. */
  form: StrengthView | null;
  /** The record at this Course: shown beside the Fit Score, never inside it. */
  venueRecord: StrengthView | null;
}

export interface TournamentView {
  name: string;
  season: number;
  startDate: string;
  endDate: string;
  /** The venue as the Source writes it, kept even when no Course is matched. */
  courseName: string | null;
  /** The schedule's Location: a US state or a country. */
  location: string | null;
  sourceUrl: string | null;
}

/** The stored facts about the Course the page needs, including the working of the hole check. */
export interface CourseView {
  name: string;
  /**
   * The name the page prints: the schedule's own spelling of this Course where
   * `lib/courses/match.ts`'s `courseDisplayName` can read one with confidence, `name`
   * otherwise. OpenGolfAPI's `course_name` is a machine title-casing that breaks every
   * acronym ("Tpc Sawgrass"), so this is what `app/page-view.tsx` shows instead of `name`.
   */
  displayName: string;
  /**
   * Where the Course itself came from: `opengolfapi` for one matched there, `wikipedia` for
   * one created from the Tournament's own article because OpenGolfAPI does not have it. The
   * page says which, because a gap's reason depends on which Source left it.
   */
  source: Source;
  architect: string | null;
  sourceUrl: string | null;
  attribution: string | null;
  /** Where the holes came from, when not the Course's own Source. See ADR 0005. */
  holesSource: Source | null;
  holesSourceUrl: string | null;
  holesTrusted: boolean | null;
  holesCheckedTee: string | null;
  holesYardageSum: number | null;
  holesYardageDifference: number | null;
  publishedYardage: number | null;
  /** The men's championship tee, or why there is none. See lib/championship-tee.ts. */
  championshipTee: ChampionshipTeeView;
  /** Feet above sea level, from the Course's own Wikipedia article or the elevation model. */
  altitude: number | null;
  altitudeSource: Source | null;
  /** The elevation request behind an altitude read off the model, and null for any other. */
  elevationSourceUrl: string | null;
  /** The putting surface, verbatim from the Course's own Wikipedia article. */
  greenSurface: string | null;
  /** The Wikipedia revision altitude and/or green surface were read at, whichever is stored. */
  courseFactsSourceUrl: string | null;
}

/**
 * The men's championship tee lib/championship-tee.ts picked for a Course, or why there is
 * none: no tee's card matches the published total at all, or one does but none of its gender
 * rows carries a men's (or unstated-gender) Slope and Course Rating.
 */
export type ChampionshipTeeView =
  | { status: "matched"; name: string; slope: number; rating: number }
  | { status: "no-rated-tee"; matchingTeeNames: readonly string[] }
  | { status: "no-matching-tee" };

/** One stored Course Trait, by name. */
export type StoredTraits = Readonly<Record<string, { value: number; unit: string }>>;

/** One Tournament edition: a name alone spans seasons, so the pair is the unit the record counts. */
export interface CoverageEvent {
  name: string;
  season: number;
}

/** Which editions the stored record covers, and from which kind of table. */
export interface CoverageView {
  seasons: number[];
  /** Editions with a full-field leaderboard. */
  leaderboardEvents: CoverageEvent[];
  /** Editions read only from the FedEx Cup standings' top 30 or the playoffs' qualifiers. */
  standingsEvents: CoverageEvent[];
}

/** One stored result row's edition and the table it was read from, grouped by `lib/page/load.ts`. */
export interface CoverageEditionRow {
  name: string;
  season: number;
  basis: "leaderboard" | "standings";
}

/**
 * Classifies each (name, season) edition from its own rows only: an edition with any
 * `leaderboard` row is a leaderboard edition, even when another season's edition of the same
 * Tournament was read only from standings. Order follows first appearance in `rows`, which
 * `lib/page/load.ts` sorts by start date.
 */
export function classifyCoverageEditions(rows: readonly CoverageEditionRow[]): {
  leaderboardEvents: CoverageEvent[];
  standingsEvents: CoverageEvent[];
} {
  const key = (r: { name: string; season: number }) => `${r.name}\u0000${r.season}`;
  const leaderboardKeys = new Set(rows.filter((r) => r.basis === "leaderboard").map(key));
  const leaderboardEvents: CoverageEvent[] = [];
  const standingsEvents: CoverageEvent[] = [];
  const seen = new Set<string>();
  for (const r of rows) {
    const k = key(r);
    if (seen.has(k)) continue;
    seen.add(k);
    const event: CoverageEvent = { name: r.name, season: r.season };
    if (leaderboardKeys.has(k)) {
      leaderboardEvents.push(event);
    } else {
      standingsEvents.push(event);
    }
  }
  return { leaderboardEvents, standingsEvents };
}

/**
 * One Tournament the page stepped over to reach the one it ranks: its name, the reason
 * `checkRankable` refused it, and the schedule revision that Tournament was read from. The
 * page names every one of these, because a page that quietly substituted a different
 * Tournament would be worse than the blank one it replaces.
 */
export interface SkippedTournamentView {
  name: string;
  /** Verbatim from `checkRankable`, which this repo does not reword for the page. */
  reason: string;
  sourceUrl: string | null;
}

export interface PageData {
  /** The Tournament the page ranks: the soonest one that could be, not always the soonest. */
  tournament: TournamentView;
  /** The Tournaments skipped to reach it, in schedule order. Empty when none was. */
  skipped: SkippedTournamentView[];
  course: CourseView | null;
  traits: StoredTraits;
  players: PlayerView[];
  coverage: CoverageView;
  /** The newest `player_strengths.recorded_at`, as an ISO timestamp, or null when the table is empty. */
  strengthsDerivedAt: string | null;
  /** The newest `results.recorded_at`, as an ISO timestamp, or null when the table is empty. */
  resultsReadAt: string | null;
}

/**
 * The Course a Tournament is played on, tried in order and stopped at the first name found by
 * exactly one stored Course: (1) the Tournament's own `courseId`; (2) the declared pairing's
 * OpenGolfAPI name, for a `courseName` `lib/courses/match.ts` has a hand-read pairing for; (3)
 * each qualified name `scheduledCourses` reads from `courseName`, such as "Sea Island Golf Club
 * Seaside Course"; (4) each distinct club `scheduledCourses` returns, such as "Sea Island Golf
 * Club" alone. This is what lets a multi-course schedule entry match a stored Course by a name
 * nearer to OpenGolfAPI's own than the raw schedule string ever reads. Anything looser than an
 * exact name would be a guess, and a wrong Course would make every number below it wrong, so a
 * name reached at any step that two stored Courses share ends the whole search with null rather
 * than falling through to the next one.
 */
export function matchCourse<C extends { id: number; name: string }>(
  tournament: { courseId: number | null; courseName: string | null },
  courses: readonly C[],
): C | null {
  if (tournament.courseId !== null) {
    return courses.find((c) => c.id === tournament.courseId) ?? null;
  }
  if (tournament.courseName === null) return null;

  const key = (s: string) => s.trim().replace(/\s+/g, " ").toLowerCase();
  /** The one Course `name` reads as, `undefined` for none, or `null` for more than one. */
  const byName = (name: string): C | null | undefined => {
    const wanted = key(name);
    const matches = courses.filter((c) => key(c.name) === wanted);
    if (matches.length > 1) return null;
    return matches[0];
  };

  const declared = declaredFor(tournament.courseName);
  const listed = scheduledCourses(tournament.courseName);
  const names = [
    ...(declared ? [declared.name] : []),
    ...listed.map((c) => c.name),
    ...new Set(listed.map((c) => c.club)),
  ];
  for (const name of names) {
    const found = byName(name);
    if (found === null) return null;
    if (found !== undefined) return found;
  }
  return null;
}

/** The other Courses a multi-course schedule entry lists, beside the one the page ranks. */
export interface OtherCoursesPlayed {
  /** Every Course the schedule lists for this Tournament, in schedule order. */
  listed: string[];
  /** `listed` without the one the page ranks, or all of `listed` when none of it is that one. */
  others: string[];
  /** Whether the matched Course was picked by a person's declared pairing, not by reading alone. */
  declared: boolean;
}

/**
 * What the schedule's `courseName` lists beside the one Course this page ranks, or `null` when
 * there is nothing to disclose: no `courseName` at all, or a schedule entry naming fewer than
 * two Courses. `displayName` is the matched Course's own `course.displayName`, compared against
 * each listed name to find which one it is.
 */
export function otherCoursesPlayed(
  courseName: string | null,
  displayName: string,
): OtherCoursesPlayed | null {
  if (courseName === null) return null;
  const listed = scheduledCourses(courseName).map((c) => c.name);
  if (listed.length < 2) return null;
  const others = listed.includes(displayName)
    ? listed.filter((name) => name !== displayName)
    : listed;
  return { listed, others, declared: declaredFor(courseName) !== undefined };
}

/**
 * A schedule's `course_name` rendered for reading rather than for matching: each club followed
 * by its listed courses in words, e.g. "Sea Island Golf Club (Seaside Course and Plantation
 * Course)". A name `scheduledCourses` reads as one course is returned as that course's own
 * name, unchanged. CONTEXT.md avoids "venue" for a Course, hence this name rather than that one.
 */
export function scheduledCourseLabel(courseName: string): string {
  const listed = scheduledCourses(courseName);
  const [only] = listed;
  if (listed.length <= 1) return only?.name ?? courseName.trim();

  const groups: { club: string; names: string[] }[] = [];
  for (const { club, name } of listed) {
    const group = groups.find((g) => g.club === club);
    if (group) group.names.push(name);
    else groups.push({ club, names: [name] });
  }
  return listInWords(
    groups.map((g) => {
      if (g.names.length === 1) return g.names[0]!;
      const qualifiers = g.names.map((name) => name.slice(g.club.length).trim());
      return `${g.club} (${listInWords(qualifiers)})`;
    }),
  );
}

/**
 * The Course Traits the Fit Score weighs, as the pure `fitScore` wants them. `length_yards`
 * is read from the stored `altitude_adjusted_length_yards` Trait where one is present, and
 * from `length_yards` where it is not, so the Fit Score weighs the same number the Course
 * Profile states as the Course's effective length rather than its raw published total. A
 * Course with no stored altitude is weighed on its raw total rather than refused: see
 * lib/course-traits.ts for where the adjusted Trait is derived, and docs/adr/0005 for why
 * altitude is read only where a Source holds it.
 */
export function fitTraits(traits: StoredTraits): FitCourseTraits {
  const pick = (name: FitTraitName) => traits[name]?.value ?? null;
  const adjustedLength = traits.altitude_adjusted_length_yards?.value ?? null;
  return {
    length_yards: adjustedLength ?? pick("length_yards"),
    slope_rating_gap: pick("slope_rating_gap"),
    mean_par_4_yards: pick("mean_par_4_yards"),
    longest_par_4_yards: pick("longest_par_4_yards"),
    par_5_share: pick("par_5_share"),
  };
}

/** One line of the Course Profile: a fact, or the reason it is unavailable. Never blank. */
export type ProfileLine =
  | { label: string; value: string; detail?: string }
  | { label: string; value: null; reason: string };

const yards = (n: number) => `${Math.round(n).toLocaleString("en-US")} yards`;

/**
 * Why the Traits built on hole-by-hole data are missing, in words a reader can check: the
 * sum, the published total, and the difference, as lib/opengolfapi/holes.ts found them.
 */
export function holesUnavailableReason(course: CourseView | null): string {
  if (course === null) return "No Course is matched to this Tournament.";
  // OpenStreetMap's holes give a par and a line on a map, and a line is not a card: the Course
  // has holes, so the sentence below would be untrue, but it has no yardage to measure.
  if (course.holesSource === "openstreetmap") {
    return "Not shown: OpenStreetMap gives this Course's pars but no card yardages, so there is no par 4 length to measure.";
  }
  // A Course OpenGolfAPI does not have at all, read from the Tournament's own Wikipedia
  // article: that article states a published total, never a card, so there is no hole-by-hole
  // data to check rather than some that failed a check. Saying OpenGolfAPI "gave no hole
  // data" would name the wrong Source for the gap.
  if (course.source === "wikipedia" && course.holesSource === null) {
    return "Not shown: this Course comes from the Tournament's own Wikipedia article, which states a published total rather than a hole-by-hole card.";
  }
  const whose =
    course.holesSource === "declared" ? "The hand-entered card's" : "OpenGolfAPI's";
  if (course.holesTrusted === false) {
    const sum = course.holesYardageSum;
    const published = course.publishedYardage;
    const difference = course.holesYardageDifference;
    if (sum !== null && published !== null && difference !== null) {
      const direction = difference < 0 ? "short of" : "over";
      return (
        `Not shown: ${whose} hole-by-hole yardages${course.holesCheckedTee ? ` from the ${course.holesCheckedTee} tees` : ""} ` +
        `add up to ${yards(sum)}, ${yards(Math.abs(difference))} ${direction} the published ` +
        `${yards(published)}, so every Trait built on the holes is refused.`
      );
    }
    return `Not shown: ${whose} hole-by-hole yardages disagree with the published total, so every Trait built on the holes is refused.`;
  }
  if (course.holesTrusted === null && course.holesSource === "declared") {
    return "Not shown: the hand-entered card could not be checked, because no published total is stored for this Course.";
  }
  if (course.holesTrusted === null) {
    return "Not shown: OpenGolfAPI gave no hole-by-hole data that could be checked against the published total.";
  }
  return "Not shown: not every par 4 carries a yardage at the tees that were checked.";
}

/**
 * Why the par mix and par 5 share are missing: the par check, never the yardage sum, since
 * these two rest on the holes' pars rather than their yardages and are derived whatever
 * `holes_trusted` says.
 */
export function parUnavailableReason(course: CourseView | null): string {
  if (course === null) return "No Course is matched to this Tournament.";
  if (course.source === "wikipedia" && course.holesSource === null) {
    return "Not shown: this Course comes from the Tournament's own Wikipedia article, which states a published total rather than a hole-by-hole card.";
  }
  return "Not shown: this Course fails the par check — not exactly 18 holes, each an integer par, summing to the published par — so the par mix is refused.";
}

/**
 * Why `slope_rating_gap` is missing when a tee's `yardage` does match the published total, but
 * none of its gender rows carries a men's (or unstated-gender) Slope and Course Rating: names
 * the matching tee(s), rather than claiming no tee matched at all.
 */
function noRatedChampionshipTeeReason(matchingTeeNames: readonly string[]): string {
  const plural = matchingTeeNames.length > 1;
  const list = matchingTeeNames.join(" and ");
  const possessive = plural ? "tees'" : "tee's";
  const matches = plural ? "match" : "matches";
  const card = plural ? "cards" : "card";
  const carries = plural
    ? "none of them carries a men's Slope and Course Rating"
    : "it carries no men's Slope and Course Rating";
  return `Not shown: the ${list} ${possessive} published ${card} ${matches} the published total, but ${carries}.`;
}

/**
 * The Course Profile, in the Traits' natural units, in the order a reader asks about a
 * Course. Every line is present whether or not it is known: an unknown Trait says why.
 */
export function courseProfile(
  course: CourseView | null,
  traits: StoredTraits,
  location: string | null = null,
): ProfileLine[] {
  const noCourse = "No Course is matched to this Tournament, so none of its facts are held.";
  const holes = holesUnavailableReason(course);
  const parMix = parUnavailableReason(course);
  const courseLevel = course === null ? noCourse : null;
  const t = (name: string) => traits[name]?.value;

  const lines: ProfileLine[] = [];

  if (location !== null) {
    lines.push({ label: "Location", value: location });
  }

  const length = t("length_yards");
  const adjustedLength = t("altitude_adjusted_length_yards");
  lines.push(
    length !== undefined
      ? {
          label: "Length",
          value: yards(length),
          detail:
            adjustedLength !== undefined
              ? `published championship total; plays like ${yards(adjustedLength)} adjusted for altitude`
              : "published championship total",
        }
      : {
          label: "Length",
          value: null,
          reason: courseLevel ?? "Not shown: OpenGolfAPI publishes no total yardage.",
        },
  );

  const par = t("par");
  lines.push(
    par !== undefined
      ? { label: "Par", value: String(par) }
      : {
          label: "Par",
          value: null,
          reason: courseLevel ?? "Not shown: no par is published.",
        },
  );

  const threes = t("par_3_count");
  const fours = t("par_4_count");
  const fives = t("par_5_count");
  lines.push(
    threes !== undefined && fours !== undefined && fives !== undefined
      ? {
          label: "Par mix",
          value: `${threes} par 3s, ${fours} par 4s, ${fives} par 5s`,
        }
      : { label: "Par mix", value: null, reason: parMix },
  );

  const share = t("par_5_share");
  lines.push(
    share !== undefined
      ? { label: "Par 5 share", value: `${Math.round(share * 100)}% of holes` }
      : { label: "Par 5 share", value: null, reason: parMix },
  );

  const mean = t("mean_par_4_yards");
  lines.push(
    mean !== undefined
      ? { label: "Mean par 4", value: yards(mean) }
      : { label: "Mean par 4", value: null, reason: holes },
  );

  const longest = t("longest_par_4_yards");
  lines.push(
    longest !== undefined
      ? { label: "Longest par 4", value: yards(longest) }
      : { label: "Longest par 4", value: null, reason: holes },
  );

  const gap = t("slope_rating_gap");
  const tee = course?.championshipTee ?? { status: "no-matching-tee" as const };
  lines.push(
    gap !== undefined
      ? {
          label: "Slope against rating",
          value: `${gap.toFixed(1)} points`,
          detail:
            tee.status === "matched"
              ? `Slope ${tee.slope} against Course Rating ${tee.rating.toFixed(1)}, ${tee.name} tees`
              : undefined,
        }
      : {
          label: "Slope against rating",
          value: null,
          reason:
            courseLevel ??
            (tee.status === "no-rated-tee"
              ? noRatedChampionshipTeeReason(tee.matchingTeeNames)
              : "Not shown: no tee's published card matches the published total, so there is no championship Slope and Rating to read."),
        },
  );

  const altitude = course?.altitude ?? null;
  lines.push(
    altitude !== null
      ? {
          label: "Altitude",
          // "about" only for the model: one reading on a grid 90 metres square, not a survey.
          value: `${course?.altitudeSource === "copernicus" ? "about " : ""}${altitude.toLocaleString("en-US")} feet above sea level`,
        }
      : {
          label: "Altitude",
          value: null,
          reason:
            courseLevel ??
            "Not shown: no Source we hold has stored this Course's altitude yet.",
        },
  );

  const greenSurface = course?.greenSurface ?? null;
  lines.push(
    greenSurface !== null
      ? { label: "Green surface", value: greenSurface }
      : {
          label: "Green surface",
          value: null,
          reason:
            courseLevel ??
            "Not shown: no Source we hold has stored this Course's green surface yet.",
        },
  );

  if (course?.architect) lines.push({ label: "Architect", value: course.architect });
  return lines;
}

/**
 * The daily ingest (`.github/workflows/ingest.yml`) runs once at 06:17 UTC. Two days lets one
 * missed run pass without the page crying wolf; a `derivedAt` of `null` — no Strength has ever
 * been derived — is stale however recent `now` is.
 */
const STALE_AFTER_MS = 2 * 24 * 60 * 60 * 1000;

/** Whether the newest Strengths derive is too old to trust Form's 180-day window. */
export function isStale(derivedAt: string | null, now: Date): boolean {
  if (derivedAt === null) return true;
  return now.getTime() - new Date(derivedAt).getTime() > STALE_AFTER_MS;
}

/** "28 Oct 2026" in UTC, or "never" for a table that has no row yet. */
export function formatFreshnessDate(iso: string | null): string {
  if (iso === null) return "never";
  const d = new Date(iso);
  const day = d.getUTCDate();
  const month = d.toLocaleString("en-GB", { month: "short", timeZone: "UTC" });
  const year = d.getUTCFullYear();
  return `${day} ${month} ${year}`;
}

/** "18–21 September 2026", or across a month where the Tournament spans one. */
export function formatDates(startDate: string, endDate: string): string {
  const parse = (d: string) => new Date(`${d}T00:00:00Z`);
  const start = parse(startDate);
  const end = parse(endDate);
  const month = (d: Date) => d.toLocaleString("en-GB", { month: "long", timeZone: "UTC" });
  const day = (d: Date) => d.getUTCDate();
  const year = (d: Date) => d.getUTCFullYear();
  if (year(start) !== year(end)) {
    return `${day(start)} ${month(start)} ${year(start)} – ${day(end)} ${month(end)} ${year(end)}`;
  }
  if (month(start) !== month(end)) {
    return `${day(start)} ${month(start)} – ${day(end)} ${month(end)} ${year(end)}`;
  }
  return `${day(start)}–${day(end)} ${month(end)} ${year(end)}`;
}

/**
 * The whole UTC calendar days from `now` until `startDate`: 0 on the day it starts, negative
 * once the Tournament is already under way. Compares calendar days rather than elapsed time,
 * so the answer does not depend on what hour `now` happens to carry.
 */
export function daysUntil(startDate: string, now: Date): number {
  const start = new Date(`${startDate}T00:00:00Z`).getTime();
  const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  return Math.round((start - today) / (24 * 60 * 60 * 1000));
}

/**
 * The dates and course for the heading, with location appended when non-null. `courseLabel`
 * is printed exactly as given — the caller resolves which name that is, a matched Course's
 * `displayName` or `scheduledCourseLabel` of the schedule's own `courseName` — so that a
 * stored name reaches here unsplit rather than being re-parsed as a schedule string.
 * E.g., "18–23 November 2026, at Sea Island Golf Club, Georgia" or
 * "18–23 November 2026, at a Course not yet known to us" when no course is matched.
 */
export function formatDatesAndCourse(
  startDate: string,
  endDate: string,
  courseLabel: string | null,
  location: string | null,
): string {
  const dates = formatDates(startDate, endDate);
  const courseClause = courseLabel ? `at ${courseLabel}` : "at a Course not yet known to us";
  const locationClause = location ? `, ${location}` : "";
  return `${dates}, ${courseClause}${locationClause}`;
}

/** A list in prose: "A", "A and B", "A, B and C". */
export function listInWords(items: readonly string[]): string {
  if (items.length <= 1) return items.join("");
  return `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
}

/** The results coverage in plain words, one sentence per fact, for the page to print as it is. */
export function coverageSentences(coverage: CoverageView): string[] {
  const { seasons, leaderboardEvents, standingsEvents } = coverage;
  const total = leaderboardEvents.length + standingsEvents.length;
  if (total === 0) {
    return [
      "No results are stored yet, so no Player has a Strength and none has a Fit Score.",
      "Regular tour events would not be covered in any case, because no source we can publish from carries their results.",
    ];
  }
  const season =
    seasons.length === 0
      ? ""
      : ` from the ${listInWords(seasons.map(String))} season${seasons.length > 1 ? "s" : ""}`;
  const sentences = [`The record covers ${total} event${total === 1 ? "" : "s"}${season}.`];
  const named = (events: readonly CoverageEvent[]) =>
    listInWords(events.map((e) => `${e.name} (${e.season})`));
  if (leaderboardEvents.length > 0) {
    sentences.push(
      `Full-field leaderboards, every Player who teed off: ${named(leaderboardEvents)}.`,
    );
  }
  if (standingsEvents.length > 0) {
    sentences.push(
      `Finishes only, from tables that list only Players who had a good season, the top 30 of the FedEx Cup standings or a playoff event's qualifiers: ${named(standingsEvents)}.`,
    );
  }
  sentences.push(
    "Regular tour events are not covered, because no source we can publish from carries their results. A Player whose season was mostly regular events has little or no record here, which says nothing about how good they are.",
  );
  return sentences;
}
