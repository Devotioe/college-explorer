import assert from "node:assert/strict";
import test from "node:test";
import { MAX_NAME_LENGTH, MAX_RESULT_CHARS, cleanPathName, defaultPathName, formatPathTime, parseSavedResult, readSavedResult, savedSnapshot } from "../lib/ai-learning-path-saved.ts";

const result = (extra = {}) => ({
  goal: "我想做 app", school: "NCCU", startTerm: "116-1", semesters: 4, creditCap: 9,
  skills: [{ name: "程式", keywords: ["程式"], priority: 1 }],
  courses: [{ id: "c1", title: "程式設計", credits: 3 }, { id: "c2", title: "資料結構", credits: 3 }],
  candidateCount: 10, manualLayout: { terms: { "116-1": ["c2"], "116-2": ["c1"] }, overflow: [] }, swaps: [["c1", "c3"]], ...extra,
});

test("the default name is the shortened goal and the Taipei date", () => {
  assert.equal(defaultPathName("我想做 app", new Date("2026-12-13T10:00:00Z")), "我想做 app · 2026-12-13");
  // 17:00 UTC is already the next day in Taipei
  assert.equal(defaultPathName("x", new Date("2026-12-13T17:00:00Z")), "x · 2026-12-14");
  assert.equal(defaultPathName("一".repeat(40), new Date("2026-01-01T00:00:00Z")), "一".repeat(24) + "… · 2026-01-01");
  assert.equal(defaultPathName("  ", new Date("2026-01-01T00:00:00Z")), "學習路徑 · 2026-01-01");
});

test("names are trimmed, collapsed and capped; non-strings become empty", () => {
  assert.equal(cleanPathName("  我的   路徑 "), "我的 路徑");
  assert.equal(cleanPathName("a".repeat(200)).length, MAX_NAME_LENGTH);
  for (const value of [undefined, null, 5, {}, "   "]) assert.equal(cleanPathName(value), "");
});

test("a valid result keeps the manual layout and swaps and only the known keys", () => {
  const parsed = parseSavedResult(result({ evil: "<script>", usage: { calls: [] } }));
  assert.ok(parsed.ok);
  assert.equal(parsed.data.courseCount, 2);
  assert.equal(parsed.data.semesters, 4);
  const stored = readSavedResult(parsed.data.result);
  assert.deepEqual(Object.keys(stored).sort(), ["candidateCount", "courses", "creditCap", "goal", "manualLayout", "school", "semesters", "skills", "startTerm", "swaps"]);
  assert.deepEqual(stored.swaps, [["c1", "c3"]]);
  assert.equal(parseSavedResult(result({ manualLayout: null, swaps: undefined })).ok, true);
});

test("invalid results are rejected with a message", () => {
  const bad = [
    null, "x", [], result({ goal: "a" }), result({ goal: 5 }), result({ semesters: 0 }), result({ semesters: 9 }), result({ semesters: 2.5 }),
    result({ creditCap: 1 }), result({ creditCap: 26 }), result({ startTerm: "2026" }), result({ startTerm: undefined }),
    result({ skills: "x" }), result({ skills: [1] }), result({ courses: [] }), result({ courses: [{ id: 1, title: "x" }] }), result({ courses: [{ id: "a" }] }),
    result({ courses: Array.from({ length: 81 }, (_, index) => ({ id: "c" + index, title: "t" })) }),
    result({ manualLayout: { terms: 5, overflow: [] } }), result({ manualLayout: { terms: { a: "x" }, overflow: [] } }), result({ manualLayout: { terms: {}, overflow: [1] } }),
    result({ swaps: [["a"]] }), result({ swaps: [["a", "b", "c"]] }), result({ swaps: "x" }),
    result({ skills: [{ name: "x".repeat(MAX_RESULT_CHARS) }] }),
  ];
  for (const value of bad) {
    const parsed = parseSavedResult(value);
    assert.equal(parsed.ok, false, JSON.stringify(value)?.slice(0, 80));
    assert.ok(parsed.error);
  }
});

test("the snapshot changes with the layout, the swaps and the settings, not with key order of unrelated data", () => {
  const base = { goal: "g", semesters: 4, creditCap: 9, courses: [{ id: "a" }] };
  assert.equal(savedSnapshot(base), savedSnapshot({ ...base, manualLayout: null, swaps: [] }));
  assert.notEqual(savedSnapshot(base), savedSnapshot({ ...base, semesters: 5 }));
  assert.notEqual(savedSnapshot(base), savedSnapshot({ ...base, creditCap: 12 }));
  assert.notEqual(savedSnapshot(base), savedSnapshot({ ...base, manualLayout: { terms: {}, overflow: ["a"] } }));
  assert.notEqual(savedSnapshot(base), savedSnapshot({ ...base, swaps: [["a", "b"]] }));
});

test("stored text that is not a result reads as null; times show in Taipei", () => {
  assert.equal(readSavedResult("{oops"), null);
  assert.equal(readSavedResult("[1]"), null);
  assert.equal(formatPathTime(Date.UTC(2026, 11, 13, 7, 4)), "2026/12/13 15:04");
});
