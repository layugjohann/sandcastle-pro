import { describe, expect, it } from "vitest";
import { capitalize } from "../src/mock-text.js";

describe("capitalize", () => {
  it("upper-cases the first character", () => {
    expect(capitalize("hello")).toBe("Hello");
  });
  it("returns an empty string unchanged", () => {
    expect(capitalize("")).toBe("");
  });
  it("leaves the rest unchanged", () => {
    expect(capitalize("hELLO")).toBe("HELLO");
  });
});
