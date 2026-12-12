import assert from "node:assert/strict";
import test from "node:test";
import seed from "../data/course-seed.json" with { type: "json" };
import {
  collectCandidates, inferOfferingTerm, isCompletedGrade, nextNccuTerm, planTerms, prerequisiteTitles,
  scheduleLearningPath, validateCourseSelection, validateSkillPlan,
} from "../lib/ai-learning-path.ts";
import { indexRecommendationCourses, recommendCourses } from "../lib/course-recommendations.ts";

function course(id, properties = {}) {
  return { id, code: id, title: id, credits: 3, department: "", skill: "程式", reason: "", priority: 2, dependsOn: [], term: "either", notes: [], ...properties };
}
const terms = (count, start = { year: 115, semester: 2 }) => planTerms(start, count);
const ids = (plan) => plan.terms.map(({ courses }) => courses.map(({ id }) => id));

test("validates the skill plan from the model", () => {
  const skills = validateSkillPlan({ skills: [
    { name: " UI 設計 ", keywords: ["介面設計", "介面設計", "x", "UX"], priority: 3 },
    { name: "程式設計", keywords: [], priority: 9 },
    { name: "程式設計", keywords: ["重複"], priority: 1 },
    { name: "", keywords: ["空白"], priority: 1 },
  ] });
  assert.deepEqual(skills, [
    { name: "UI 設計", keywords: ["介面設計", "UX"], priority: 3 },
    { name: "程式設計", keywords: ["程式設計"], priority: 3 },
  ]);
  assert.deepEqual(validateSkillPlan(null), []);
  assert.deepEqual(validateSkillPlan({ skills: "nope" }), []);
});

test("drops course ids outside the candidate set and dependencies that were not selected", () => {
  const skills = [{ name: "程式", keywords: ["程式"], priority: 1 }];
  const selection = validateCourseSelection({ courses: [
    { course_id: "a", skill: "程式", reason: "基礎", depends_on: [], priority: 1 },
    { course_id: "b", skill: "不存在的能力", reason: "進階", depends_on: ["a", "b", "ghost", "c"], priority: 2 },
    { course_id: "ghost", skill: "程式", reason: "幻覺課", depends_on: [], priority: 1 },
    { course_id: "a", skill: "程式", reason: "重複", depends_on: [], priority: 3 },
  ] }, new Set(["a", "b", "c"]), skills);
  assert.deepEqual(selection.map(({ courseId, skill, dependsOn }) => [courseId, skill, dependsOn]), [["a", "程式", []], ["b", "程式", ["a"]]]);
  assert.equal(selection[0].reason, "基礎");
  assert.deepEqual(validateCourseSelection({ courses: [{ course_id: 1 }] }, new Set(["1"]), skills), []);
});

test("infers the usual offering semester from history", () => {
  // Fall-only history is not evidence of a fall-only course because spring snapshots are partial.
  assert.equal(inferOfferingTerm(["115-1", "114-1", "113-1"]), "either");
  assert.equal(inferOfferingTerm(["114-2", "113-2"]), "spring");
  assert.equal(inferOfferingTerm(["115-1", "114-2", "114-1", "113-2"]), "either");
  assert.equal(inferOfferingTerm(["115-1", "114-1", "113-1", "112-1", "111-1", "113-2"]), "either");
  assert.equal(inferOfferingTerm(["114-2", "113-2", "112-2", "111-2", "115-1"]), "spring");
  assert.equal(inferOfferingTerm(["近五年無開課紀錄"]), "unknown");
  assert.equal(inferOfferingTerm(undefined), "unknown");
});

test("parses NCCU prerequisite titles and completed grades", () => {
  assert.deepEqual(prerequisiteTitles("[ 程式設計一(單學期)(修習且及格)] 及 [ 資料結構(單學期)(修習且及格) 或 演算法(單學期)(有修即可)]"), ["程式設計一", "資料結構", "演算法"]);
  assert.deepEqual(prerequisiteTitles("無先修設定"), []);
  assert.equal(isCompletedGrade("85"), true);
  assert.equal(isCompletedGrade("A-"), true);
  assert.equal(isCompletedGrade("抵免"), true);
  assert.equal(isCompletedGrade("59"), false);
  assert.equal(isCompletedGrade("W"), false);
  assert.equal(isCompletedGrade("未登錄"), false);
});

test("starts from the next NCCU semester", () => {
  assert.deepEqual(nextNccuTerm(new Date(2026, 11, 12)), { year: 115, semester: 2 });
  assert.deepEqual(nextNccuTerm(new Date(2027, 0, 20)), { year: 115, semester: 2 });
  assert.deepEqual(nextNccuTerm(new Date(2027, 3, 1)), { year: 116, semester: 1 });
  assert.deepEqual(terms(3).map(({ term, label }) => [term, label]), [["115-2", "115 學年下學期"], ["116-1", "116 學年上學期"], ["116-2", "116 學年下學期"]]);
});

test("schedules prerequisites first, respects offering terms and the credit cap", () => {
  const plan = scheduleLearningPath([
    course("app", { dependsOn: ["prog"], priority: 1, term: "fall" }),
    course("prog", { priority: 2 }),
    course("db", { term: "spring" }),
    course("ux", { priority: 3 }),
  ], terms(3), 6);
  assert.deepEqual(ids(plan), [["prog", "db"], ["app", "ux"], []]);
  assert.equal(plan.overflow.length, 0);
  assert.ok(plan.terms.every(({ credits }) => credits <= 6));
});

test("keeps high-priority courses and explains what overflows", () => {
  const plan = scheduleLearningPath([
    course("extra", { priority: 3 }),
    course("core", { priority: 1 }),
    course("advanced", { priority: 1, dependsOn: ["core"] }),
    course("fallOnly", { term: "fall" }),
    course("afterExtra", { dependsOn: ["extra"] }),
  ], terms(1), 3);
  assert.deepEqual(ids(plan), [["core"]]);
  const reasons = Object.fromEntries(plan.overflow.map(({ id, overflowReason }) => [id, overflowReason]));
  assert.deepEqual(reasons, { advanced: "semesters", afterExtra: "prerequisite", extra: "credits", fallOnly: "term" });
  assert.ok(plan.overflow.every(({ explanation }) => explanation.length > 0));
  assert.ok(plan.notes.some((note) => note.includes("延伸選修")));
});

test("a prerequisite inherits the priority of the course that needs it", () => {
  const plan = scheduleLearningPath([
    course("nice", { priority: 2 }),
    course("base", { priority: 3 }),
    course("goal", { priority: 1, dependsOn: ["base"] }),
  ], terms(2), 3);
  assert.deepEqual(ids(plan), [["base"], ["goal"]]);
  assert.equal(plan.overflow[0].id, "nice");
  assert.equal(plan.overflow[0].overflowReason, "credits");
});

test("rescheduling with more semesters only changes placement", () => {
  const courses = [course("a", { priority: 1 }), course("b", { dependsOn: ["a"] }), course("c", { dependsOn: ["b"] })];
  assert.equal(scheduleLearningPath(courses, terms(2), 9).overflow[0].overflowReason, "semesters");
  assert.deepEqual(ids(scheduleLearningPath(courses, terms(3), 9)), [["a"], ["b"], ["c"]]);
});

test("breaks dependency cycles and allows a single course above the cap", () => {
  const plan = scheduleLearningPath([
    course("x", { dependsOn: ["y"], priority: 1 }), course("y", { dependsOn: ["x"], priority: 3 }), course("big", { credits: 6 }),
  ], terms(3), 3);
  assert.equal(plan.overflow.length, 0);
  assert.ok(plan.notes.some((note) => note.includes("互相依賴")));
  assert.ok(plan.terms.some(({ courses }) => courses.some(({ id }) => id === "big")));
});

test("collects deduplicated candidates for skill keywords from the real NCCU catalog", () => {
  const courses = new Map(seed.records.filter(({ course }) => course.school === "NCCU")
    .map(({ course }) => [course.id, { ...course, title: course.titleZh }]));
  const index = indexRecommendationCourses([...courses.values()]);
  const candidates = collectCandidates([
    { name: "程式設計", keywords: ["程式設計", "programming", "資料結構"], priority: 1 },
    { name: "介面設計", keywords: ["人機互動", "使用者經驗"], priority: 2 },
  ], courses, (query) => recommendCourses(query, index));
  assert.ok(candidates.length >= 10 && candidates.length <= 48);
  const titles = candidates.map(({ course }) => course.titleZh.normalize("NFKC").replace(/\s/gu, ""));
  assert.equal(new Set(titles).size, titles.length);
  assert.ok(titles.some((title) => title.includes("程式設計")));
  assert.ok(candidates.every(({ course }) => course.school === "NCCU"));
});
