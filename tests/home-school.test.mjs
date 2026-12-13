import assert from "node:assert/strict";
import test from "node:test";
import {
  collectCandidates, extendLearningPath, nextAcademicTerm, nextNccuTerm, parsePlanTerm, planTerms, schoolSelectionInstructions,
} from "../lib/ai-learning-path.ts";
import { parseSavedResult } from "../lib/ai-learning-path-saved.ts";
import {
  OTHER_SCHOOL_WEIGHT, courseSchool, inSchoolScope, otherSchool, parseIncludeOther, parseSchool, parseSettingsBody, schoolBadge, schoolNames, schoolScope, schoolWeight,
} from "../lib/home-school.ts";
import { signToken, verifyToken } from "../lib/ai-learning-path-token.ts";

const nccu = (n, extra = {}) => ({ id: "nccu-" + n, school: "NCCU", title: "政大課" + n, level: "大學部", ...extra });
const nthu = (n, extra = {}) => ({ id: "nthu-" + n, school: "NTHU", title: "清大課" + n, level: "大學部", ...extra });

// --- settings ---

test("school values: only NCCU and NTHU are accepted, the other school is the opposite one", () => {
  assert.equal(parseSchool("NCCU"), "NCCU");
  assert.equal(parseSchool("NTHU"), "NTHU");
  for (const bad of ["nccu", "", null, undefined, 1, {}, "NTU"]) assert.equal(parseSchool(bad), undefined);
  assert.equal(otherSchool("NCCU"), "NTHU");
  assert.equal(otherSchool("NTHU"), "NCCU");
  assert.deepEqual([schoolNames.NCCU, schoolNames.NTHU], ["政大", "清大"]);
});

test("settings body validation accepts a valid home school and rejects everything else", () => {
  assert.deepEqual(parseSettingsBody({ homeSchool: "NTHU" }), { ok: true, homeSchool: "NTHU" });
  assert.deepEqual(parseSettingsBody({ homeSchool: "NCCU", extra: 1 }), { ok: true, homeSchool: "NCCU" });
  for (const bad of [null, undefined, "NTHU", [], {}, { homeSchool: "NTU" }, { homeSchool: null }, { school: "NTHU" }]) assert.equal(parseSettingsBody(bad).ok, false);
});

test("the include-other switch is only on for a real true", () => {
  assert.equal(parseIncludeOther(true), true);
  for (const value of [false, undefined, null, "true", 1, "on"]) assert.equal(parseIncludeOther(value), false);
});

// --- school filtering and priority ---

test("scope: only the home school unless the switch is on, then both with the home school first", () => {
  assert.deepEqual(schoolScope("NCCU", false), ["NCCU"]);
  assert.deepEqual(schoolScope("NTHU", false), ["NTHU"]);
  assert.deepEqual(schoolScope("NCCU", true), ["NCCU", "NTHU"]);
  assert.deepEqual(schoolScope("NTHU", true), ["NTHU", "NCCU"]);
  const courses = [nccu(1), nthu(1), { id: "nccu-9" }, { id: "nthu-9" }];
  assert.deepEqual(courses.filter((course) => inSchoolScope(course, schoolScope("NCCU", false))).map(({ id }) => id), ["nccu-1", "nccu-9"]);
  assert.deepEqual(courses.filter((course) => inSchoolScope(course, schoolScope("NTHU", false))).map(({ id }) => id), ["nthu-1", "nthu-9"]);
  assert.equal(courses.filter((course) => inSchoolScope(course, schoolScope("NTHU", true))).length, 4);
});

const search = (ids) => () => ids.map((id) => ({ id }));
const skill = [{ name: "程式", keywords: ["程式"], priority: 1 }];

test("home-school courses outrank equally ranked courses of the other school", () => {
  const courses = new Map([nccu(1), nccu(2), nthu(1), nthu(2)].map((course) => [course.id, course]));
  // The search ranks the other school first; the weight keeps the home school ahead of equal rank gaps.
  const ranked = (home) => collectCandidates(skill, courses, search(["nthu-1", "nccu-1", "nthu-2", "nccu-2"]), { weight: (course) => schoolWeight(course, home) });
  assert.deepEqual(ranked("NCCU").map(({ course }) => course.id).slice(0, 2), ["nccu-1", "nthu-1"]);
  assert.deepEqual(ranked("NTHU").map(({ course }) => course.id).slice(0, 2), ["nthu-1", "nthu-2"]);
  // Without a weight the order is the search order.
  assert.equal(collectCandidates(skill, courses, search(["nthu-1", "nccu-1"])).at(0).course.id, "nthu-1");
  assert.equal(schoolWeight(nccu(1), "NCCU"), 1);
  assert.equal(schoolWeight(nthu(1), "NCCU"), OTHER_SCHOOL_WEIGHT);
});

test("the weight lowers other-school courses but a much better match still wins, and the cap is unchanged", () => {
  const courses = new Map();
  const order = [];
  for (let index = 0; index < 60; index += 1) {
    const course = index % 2 === 0 ? nthu(index) : nccu(index);
    courses.set(course.id, course);
    order.push(course.id);
  }
  const result = collectCandidates(skill, courses, search(order), { limit: 48, perKeyword: 60, weight: (course) => schoolWeight(course, "NCCU") });
  assert.equal(result.length, 48);
  const home = result.filter(({ course }) => courseSchool(course) === "NCCU").length;
  assert.ok(home > result.length / 2, "home school should be the majority, got " + home);
  assert.equal(collectCandidates(skill, courses, search(order), { limit: 10 }).length, 10);
});

test("identical titles at both schools collapse to one candidate, the home school's", () => {
  const courses = new Map([
    ["nthu-1", nthu(1, { title: "微積分" })], ["nccu-1", nccu(1, { title: "微積分" })],
  ]);
  const [only, ...rest] = collectCandidates(skill, courses, search(["nthu-1", "nccu-1"]), { weight: (course) => schoolWeight(course, "NCCU") });
  assert.equal(rest.length, 0);
  assert.equal(only.course.id, "nccu-1");
});

// --- badge ---

test("the red badge shows the other school's name, and nothing for home-school courses", () => {
  assert.equal(schoolBadge(nthu(1), "NCCU"), "清大");
  assert.equal(schoolBadge(nccu(1), "NCCU"), null);
  assert.equal(schoolBadge(nccu(1), "NTHU"), "政大");
  assert.equal(schoolBadge(nthu(1), "NTHU"), null);
});

test("the badge works for alternatives and for older saved courses without a school field", () => {
  assert.equal(schoolBadge({ id: "nthu-cs-2351" }, "NCCU"), "清大");
  assert.equal(schoolBadge({ id: "nccu-000211011-115-1" }, "NTHU"), "政大");
  assert.equal(schoolBadge({ id: "nccu-1" }, "NCCU"), null);
  // An explicit school wins over the id; unknown values fall back to the id.
  assert.equal(courseSchool({ id: "nccu-1", school: "NTHU" }), "NTHU");
  assert.equal(courseSchool({ id: "nthu-1", school: "xx" }), "NTHU");
  assert.equal(courseSchool({ id: "other", school: null }), "NCCU");
});

// --- term inference and prompts ---

test("the next-term helper is shared by both schools and the old name still works", () => {
  const now = new Date("2026-12-13T00:00:00+08:00");
  assert.deepEqual(nextAcademicTerm(now), { year: 115, semester: 2 });
  assert.equal(nextNccuTerm, nextAcademicTerm);
  assert.equal(planTerms(parsePlanTerm("115-2"), 2)[1].term, "116-1");
});

test("the selection prompt names both schools and says home-school courses come first", () => {
  const text = schoolSelectionInstructions("清大", "政大");
  assert.match(text, /本校是清大/u);
  assert.match(text, /外校（政大）/u);
  assert.match(text, /優先選本校/u);
});

test("courses of the other school with unknown terms can be fixed on a path and new ones still schedule around them", () => {
  const terms = planTerms(parsePlanTerm("115-2"), 3);
  const course = (id, school, term = "unknown") => ({
    id, school, code: id, title: id, credits: 3, department: "系", dependsOn: [], term, notes: [], skill: "能力", reason: "", priority: 2,
  });
  const fixed = [course("nthu-1", "NTHU")];
  const layout = { terms: { "115-2": ["nthu-1"], "116-1": [], "116-2": [] }, overflow: [] };
  const result = extendLearningPath(fixed, layout, [course("nccu-1", "NCCU", "fall"), course("nthu-2", "NTHU")], terms, 3);
  assert.deepEqual(result.layout.terms["115-2"], ["nthu-1"]);
  assert.ok(result.layout.terms["116-1"].includes("nccu-1"));
  assert.ok(result.layout.terms["116-1"].includes("nthu-2") || result.layout.terms["116-2"].includes("nthu-2"));
});

// --- saved path settings and the token ---

const savedPath = (extra = {}) => ({
  goal: "我想做 app", school: "NCCU", startTerm: "115-2", semesters: 4, creditCap: 9, skills: [], courses: [{ id: "nccu-1", title: "課" }], ...extra,
});

test("saved paths keep valid school settings, drop invalid ones, and old paths simply have none", () => {
  const kept = JSON.parse(parseSavedResult(savedPath({ homeSchool: "NTHU", includeOtherSchool: true })).data.result);
  assert.deepEqual([kept.homeSchool, kept.includeOtherSchool], ["NTHU", true]);
  const dropped = JSON.parse(parseSavedResult(savedPath({ homeSchool: "NTU", includeOtherSchool: "yes", evil: 1 })).data.result);
  assert.equal(dropped.homeSchool, undefined);
  assert.equal(dropped.includeOtherSchool, undefined);
  assert.equal(dropped.evil, undefined);
  const old = JSON.parse(parseSavedResult(savedPath()).data.result);
  assert.equal(old.homeSchool, undefined);
  assert.equal(old.includeOtherSchool === true, false);
});

const retag = (token, change) => {
  const [body, signature] = token.split(".");
  const json = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
  return Buffer.from(JSON.stringify(change(json))).toString("base64url") + "." + signature;
};

test("the home school and the switch are covered by the signed stage-one token", async () => {
  const payload = { goal: "我想做 app", user: "u1", skills: [], questions: [], usage: [], mode: "replace", modeReason: "", homeSchool: "NTHU", includeOther: true };
  const token = await signToken(payload, "secret", 1_000, 60_000);
  const verified = await verifyToken(token, "secret", 2_000);
  assert.deepEqual([verified.homeSchool, verified.includeOther], ["NTHU", true]);
  for (const edit of [
    (json) => ({ ...json, homeSchool: "NCCU" }),
    (json) => ({ ...json, includeOther: false }),
    (json) => Object.fromEntries(Object.entries(json).filter(([key]) => key !== "homeSchool")),
  ]) assert.equal(await verifyToken(retag(token, edit), "secret", 2_000), null);
});
