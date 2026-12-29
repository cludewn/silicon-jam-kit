import { expect, it } from "vitest";
import { parseDocument, validateDocument } from "../src/core/validation.js";

const good = { schemaVersion: 1, name: "Jam", people: [] };

it.each([
  ['{"schemaVersion":2,"schemaVersion":1}', "duplicate-key"],
  ['{"people":[{"id":"a","\\u0069d":"b"}]}', "duplicate-key"],
  ['{"x":1,"x":2,}', "duplicate-key"],
  ['{"a":1,}', "invalid-json"],
  ['{/*comment*/"a":1}', "invalid-json"],
  ['{"a":true} trailing', "invalid-json"],
  ['{"a":"\\uD800"}', "invalid-json"],
  ['{"a": 1e9999}', "invalid-json"],
  ['{"schemaVersion":1.00000000000000001}', "invalid-json"],
  ['{"a":1e-999}', "invalid-json"],
  ['{"a":01}', "invalid-json"],
  ["", "invalid-json"],
  ["[".repeat(33) + "]".repeat(33), "input-limit-exceeded"],
  ['{"x":'.repeat(33) + "1" + "}".repeat(33), "input-limit-exceeded"],
  [" ".repeat(1024 * 1024 + 1), "input-limit-exceeded"],
])("rejects unsafe input at the text boundary (case %#)", (text, code) => {
  expect(parseDocument("config", text)).toMatchObject({
    ok: false,
    errors: [{ code, path: "" }],
  });
});

it("checks repeated keys only within one object and preserves escaped strings", () => {
  const text = String.raw`{"schemaVersion":10e-1,"name":"🍣, \"name\": [","people":[{"id":"a"},{"id":"b","githubId":1.50e2}]}`;
  expect(parseDocument("config", text)).toEqual({
    ok: true,
    value: JSON.parse(text) as unknown,
  });
});

it.each([
  undefined,
  NaN,
  Infinity,
  1n,
  new Date(),
  () => true,
  Symbol(),
  "\udfff",
  Array(1),
])("rejects non-JSON form data (case %#)", (value) => {
  expect(validateDocument("config", { ...good, name: value })).toMatchObject({
    ok: false,
    errors: [{ code: "invalid-json" }],
  });
});

it("rejects nonstandard arrays before they can throw or hide duplicate IDs", () => {
  let calls = 0;
  for (const prototype of [
    null,
    {
      entries() {
        calls++;
        throw new Error("must not call");
      },
    },
    {
      entries() {
        calls++;
        return [];
      },
    },
    class extends Array<unknown> {}.prototype,
  ]) {
    const people = [{ id: "host" }, { id: "host" }];
    Object.setPrototypeOf(people, prototype);
    expect(validateDocument("config", { ...good, people })).toMatchObject({
      ok: false,
      errors: [{ code: "invalid-json" }],
    });
  }
  expect(calls).toBe(0);
  const people = Object.freeze([{ id: "host" }]);
  expect(validateDocument("config", { ...good, people }).ok).toBe(true);
});

it("bounds cyclic form data and refuses accessors without invoking them", () => {
  const loop: unknown[] = [];
  loop.push(loop);
  expect(validateDocument("config", { ...good, people: loop })).toMatchObject({
    ok: false,
    errors: [{ code: "input-limit-exceeded" }],
  });
  const getter = {
    ...good,
    get name() {
      throw new Error("must not read");
    },
  };
  expect(validateDocument("config", getter).ok).toBe(false);
});

it.each([null, "1", 1.5, false, Number.MAX_SAFE_INTEGER + 1])(
  "rejects malformed schema version %j",
  (schemaVersion) => {
    expect(
      validateDocument("config", { ...good, schemaVersion }),
    ).toMatchObject({
      ok: false,
      errors: [{ code: "invalid-schema-version", path: "/schemaVersion" }],
    });
  },
);
it("distinguishes absent, unsupported and structurally invalid input", () => {
  expect(validateDocument("config", {})).toMatchObject({
    ok: false,
    errors: [{ code: "invalid-schema-version" }],
  });
  expect(validateDocument("config", { schemaVersion: 2 })).toMatchObject({
    ok: false,
    errors: [{ code: "unsupported-schema-version" }],
  });
  for (const value of [null, [], 1, "1"])
    expect(validateDocument("config", value)).toMatchObject({
      ok: false,
      errors: [{ code: "schema-violation", path: "" }],
    });
});

it("preserves the input and keeps errors stable across calls without echoing values", () => {
  const before = { ...good, people: [{ id: "do not log" }] };
  const value = Object.freeze({ ...before });
  const failure = validateDocument("config", value);
  expect(validateDocument("config", Object.freeze(good))).toEqual({
    ok: true,
    value: good,
  });
  expect(failure).toMatchObject({
    ok: false,
    errors: [{ code: "schema-violation", path: "/people/0/id" }],
  });
  expect(JSON.stringify(failure)).not.toContain("do not log");
  expect(value).toEqual(before);
  expect(
    parseDocument(
      "config",
      '{"schemaVersion":1,"name":"Jam","people":[],"__proto__":{}}',
    ).ok,
  ).toBe(false);
});
