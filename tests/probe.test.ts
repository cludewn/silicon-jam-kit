import { expect, it } from "vitest";
import { parseProbe, probeBase } from "../src/core/probe.js";

it("keeps titles as data and derives paths from the collection and ID", () => {
  expect(
    parseProbe([
      ["jams", "001", "<sample>"],
      ["agents", "a-b", "例🍣\n<青>"],
    ]),
  ).toEqual([
    { path: "/jams/001", title: "<sample>" },
    { path: "/agents/a-b", title: "例🍣\n<青>" },
  ]);
  expect(probeBase("/my-project/")).toBe("/my-project/");
});

it.each(["\ud800", "\udfff", "\0", "\r", "\r\n"])(
  "rejects a title that cannot round-trip through HTML (%j)",
  (character) => {
    expect(() => parseProbe([["jams", "001", "a" + character + "b"]])).toThrow(
      "Invalid probe row",
    );
  },
);

it.each([
  "../x",
  "a/b",
  "a\\b",
  "%2e",
  "CON",
  "nul",
  "a.".repeat(20),
  "--option",
])("rejects unsafe ID %s", (id) => {
  expect(() => parseProbe([["jams", id, "title"]])).toThrow();
});

it("rejects malformed, ambiguous or oversized fixtures", () => {
  const row = ["agents", "a", "title"];
  for (const input of [
    null,
    [],
    {},
    [null],
    [row, row],
    [[...row, "extra"]],
    [["other", "a", "t"]],
    [["agents", 1, "t"]],
    [["agents", "a", " "]],
    [["agents", "a", "x".repeat(121)]],
    Array.from({ length: 11 }, () => row),
  ]) {
    expect(() => parseProbe(input)).toThrow();
  }
});

it.each([
  undefined,
  "/",
  "//host/",
  "/../",
  "/a/b/",
  "/a?",
  "demo",
  "/NUL/",
  "/assets/",
])("rejects invalid base %s", (value) => {
  expect(() => probeBase(value)).toThrow();
});
