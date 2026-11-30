import { describe, expect, it } from "vitest";
import { metadata } from "./metadata";

describe("metadata", () => {
  it("does not call the Roster the field", () => {
    expect(metadata.description).not.toMatch(/\bfield\b/i);
  });
});
