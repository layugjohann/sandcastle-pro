import { describe, expect, it } from "vitest";
import { capitalize, titleCase } from "../src/mock-text.js";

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

describe("titleCase", () => {
  it("capitalizes every word", () => {
    expect(titleCase("the quick fox")).toBe("The Quick Fox");
  });
  it("returns an empty string unchanged", () => {
    expect(titleCase("")).toBe("");
  });
});
