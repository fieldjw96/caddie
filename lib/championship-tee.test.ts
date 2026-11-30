// @vitest-environment node

import { describe, expect, it } from "vitest";
import type { CourseTee } from "../db/schema";
import { pickChampionshipTee } from "./championship-tee";

const tee = (overrides: Partial<CourseTee> = {}): CourseTee => ({
  name: "Black",
  gender: "Male",
  par: 72,
  yardage: 7300,
  rating: 75.8,
  slope: 148,
  ...overrides,
});

describe("pickChampionshipTee", () => {
  it("picks the male tee at the published yardage", () => {
    const result = pickChampionshipTee([tee()], 7300);
    expect(result).toEqual({ status: "matched", tee: tee() });
  });

  it("picks the male tee over a female tee at the same yardage, whichever comes first", () => {
    const female = tee({ gender: "Female", slope: 154, rating: null });
    const male = tee({ gender: "Male", slope: 148, rating: 75.8 });

    expect(pickChampionshipTee([female, male], 7300)).toEqual({
      status: "matched",
      tee: male,
    });
    expect(pickChampionshipTee([male, female], 7300)).toEqual({
      status: "matched",
      tee: male,
    });
  });

  it("prefers the male tee over a rated female tee, not merely an unrated one", () => {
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

    expect(pickChampionshipTee([female, male], 6739)).toEqual({
      status: "matched",
      tee: male,
    });
  });

  it("compares gender trimmed and case-insensitively", () => {
    const male = tee({ gender: "  MALE  " });
    expect(pickChampionshipTee([male], 7300)).toEqual({ status: "matched", tee: male });
  });

  it("falls back to an unstated-gender tee carrying both numbers when there is no rated male tee", () => {
    const unstated = tee({ gender: null });
    expect(pickChampionshipTee([unstated], 7300)).toEqual({
      status: "matched",
      tee: unstated,
    });
  });

  it("never returns a tee whose gender is a non-null value other than male", () => {
    const female = tee({ gender: "Female" });
    const nonBinary = tee({ gender: "Non-binary" });
    expect(pickChampionshipTee([female], 7300)).toEqual({
      status: "no-rated-tee",
      matchingTeeNames: ["Black"],
    });
    expect(pickChampionshipTee([nonBinary], 7300)).toEqual({
      status: "no-rated-tee",
      matchingTeeNames: ["Black"],
    });
  });

  it("reports no-rated-tee, naming every matching tee, when none carries both numbers", () => {
    const female = tee({ gender: "Female", slope: 154, rating: null });
    expect(pickChampionshipTee([female], 7300)).toEqual({
      status: "no-rated-tee",
      matchingTeeNames: ["Black"],
    });
  });

  it("reports no-matching-tee when no tee's yardage equals the published total", () => {
    expect(pickChampionshipTee([tee({ yardage: 7000 })], 7300)).toEqual({
      status: "no-matching-tee",
    });
    expect(pickChampionshipTee([], 7300)).toEqual({ status: "no-matching-tee" });
    expect(pickChampionshipTee(null, 7300)).toEqual({ status: "no-matching-tee" });
    expect(pickChampionshipTee([tee()], null)).toEqual({ status: "no-matching-tee" });
  });
});
