// What the smoke check asks of the production page, as a pure function over one response so
// it can be tested against the page production actually served when it was broken.
//
// Responding is not enough. On 2026-09-22 production returned HTTP 500 on every request with
// the layout's <head> intact and a Next.js error digest where the page should have been, while
// every check in CI was green. So this asks for all of: a 200, no error digest anywhere, the
// Tournament's name in its heading, and at least one *ranked* Player row. A page that renders
// its shell and an error fails on at least three of them.
//
// Having rows is not enough either. From 23 November production served 102 Player rows, every
// Fit Score resting on 75% of the Weighting, so the page had no numbered ranking, no leader and
// no "Top of the fit" — and this check stayed green for six days, because it only counted rows.
// So it asks for the answer itself rather than its inputs: at least one Player whose Fit Score
// rests on the whole Weighting.

import { PRODUCTION_URL } from "../production";
import { decodeHtmlEntities } from "../schedule/html-entities";

export type SmokeResponse = {
  /** The URL that finally answered, after any redirect. */
  url: string;
  status: number;
  body: string;
};

export type SmokeResult = {
  failures: string[];
  /** The Tournament named in the page's heading, or null if there is none. */
  tournament: string | null;
  /** How many Players the numbered ranking rendered: the answer the page exists to give. */
  rankedPlayers: number;
  /**
   * How many Players the page rendered with a Fit Score resting on part of the Weighting. Not
   * a ranking, and counted separately so a failure can say which of the two it found.
   */
  partialPlayers: number;
};

// How Next.js marks a server error in the HTML it sends. The digest appears in the React
// Server Components payload, JSON-escaped inside a <script>, as `E{\"digest\":\"...\"}`; a
// Suspense boundary that errored is a <template data-dgst>; and the error document's <html>
// carries id="__next_error__". Any one of them means a reader saw an error.
const ERROR_MARKERS: readonly { name: string; pattern: RegExp }[] = [
  { name: "a Next.js error digest", pattern: /\\?"digest\\?"\s*:\s*\\?"([^"\\]*)/ },
  { name: "a Next.js error boundary (data-dgst)", pattern: /\bdata-dgst="([^"]*)"/ },
  { name: "the Next.js error document", pattern: /<html[^>]*\bid="__next_error__"/ },
];

// app/page-view.tsx renders the Tournament as <h1 id="tournament">. app/ranking.tsx renders one
// <tr data-player> per Player with a Fit Score, in either of two tables, and adds data-ranked
// to the rows of the numbered one: a row with both markers is a Player resting on the whole
// Weighting, and a row with data-player alone is one resting on part of it.
// lib/smoke/check.test.tsx renders the real page and runs this check over it, so a change to
// either that would blind this check fails there first.
const TOURNAMENT_HEADING = /<h1\b[^>]*\bid="tournament"[^>]*>([\s\S]*?)<\/h1>/;
const PLAYER_ROW = /<tr\b[^>]*\bdata-player="[^"]+"[^>]*>/g;
const RANKED_MARKER = /\bdata-ranked\b/;

export function checkProductionPage(response: SmokeResponse): SmokeResult {
  const failures: string[] = [];

  const expected = new URL(PRODUCTION_URL);
  const answered = new URL(response.url);
  if (answered.origin !== expected.origin) {
    failures.push(
      `The answer came from ${answered.origin}, not production (${expected.origin}). This check does not vouch for any other deployment.`,
    );
  }

  if (response.status !== 200) {
    failures.push(`HTTP ${response.status}, not 200.`);
  }

  for (const { name, pattern } of ERROR_MARKERS) {
    const match = pattern.exec(response.body);
    if (match) {
      const detail = match[1] ? ` ${match[1]}` : "";
      failures.push(`The page contains ${name}${detail}.`);
    }
  }

  const heading = TOURNAMENT_HEADING.exec(response.body)?.[1];
  const tournament = heading ? decodeHtmlEntities(heading.replace(/<[^>]*>/g, "")).trim() : "";
  if (tournament === "") {
    failures.push(
      'No Tournament is named: the page has no non-empty <h1 id="tournament">. Either nothing upcoming is stored or the page did not render.',
    );
  }

  let rankedPlayers = 0;
  let partialPlayers = 0;
  for (const [row] of response.body.matchAll(PLAYER_ROW)) {
    if (RANKED_MARKER.test(row)) rankedPlayers += 1;
    else partialPlayers += 1;
  }
  if (rankedPlayers + partialPlayers === 0) {
    failures.push("No Player row: the ranking rendered no <tr data-player>.");
  } else if (rankedPlayers === 0) {
    failures.push(
      `No Player is ranked: ${partialPlayers} ${partialPlayers === 1 ? "Player has" : "Players have"} a Fit Score resting on part of the Weighting and none rests on all of it, so the page shows no numbered ranking and names no leader. Ask /api/health which Trait the Course is missing.`,
    );
  }

  return { failures, tournament: tournament || null, rankedPlayers, partialPlayers };
}
