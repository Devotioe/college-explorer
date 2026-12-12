import assert from "node:assert/strict";
import test from "node:test";
import { dropSatisfiedGroups, planTerms, scheduleLearningPath, validateCourseSelection } from "../lib/ai-learning-path.ts";
import { applySwaps, swapAlternative } from "../lib/ai-learning-path-alternatives.ts";
import { layoutFromPlan, replaceInLayout, validateLayout } from "../lib/ai-learning-path-layout.ts";

const skills = [{ name: "程式", keywords: ["程式"], priority: 1 }];
const candidates = new Set(["a", "a2", "a3", "b", "b2", "c", "taken"]);
const pick = (courses) => validateCourseSelection({ courses }, candidates, skills);
const item = (id, alternatives = [], extra = {}) => ({ course_id: id, skill: "程式", reason: "適合", order_reason: "先修", depends_on: [], priority: 1, alternatives, ...extra });

function course(id, properties = {}) {
  return { id, code: id, title: id, credits: 3, department: "", skill: "程式", reason: "原因", orderReason: "順序", priority: 2, dependsOn: [], term: "either", notes: [], ...properties };
}
const alt = (id, properties = {}) => ({ id, code: id, title: id, credits: 3, department: "", term: "either", note: "", notes: [], dependsOn: [], ...properties });

test("keeps alternatives that come from the candidate set, with their notes", () => {
  const [a] = pick([item("a", [{ course_id: "a2", note: " 內容相近 " }, { course_id: "a3", note: "" }])]);
  assert.deepEqual(a.alternatives, [{ courseId: "a2", note: "內容相近" }, { courseId: "a3", note: "" }]);
  assert.deepEqual(pick([item("a", ["a2"])])[0].alternatives, [{ courseId: "a2", note: "" }], "plain ids are accepted too");
});

test("drops alternatives outside the candidate set, duplicates and the course itself", () => {
  const [a] = pick([item("a", [{ course_id: "ghost", note: "" }, { course_id: "a", note: "" }, { course_id: "a2", note: "" }, { course_id: "a2", note: "again" }])]);
  assert.deepEqual(a.alternatives.map(({ courseId }) => courseId), ["a2"]);
});

test("a course is never both in the path and an alternative", () => {
  const selection = pick([item("a", [{ course_id: "b", note: "" }, { course_id: "a2", note: "" }]), item("b")]);
  assert.deepEqual(selection.map(({ courseId, alternatives }) => [courseId, alternatives.map(({ courseId: id }) => id)]), [["a", ["a2"]], ["b", []]]);
});

test("a course is never in two groups", () => {
  const selection = pick([item("a", [{ course_id: "a2", note: "" }, { course_id: "a3", note: "" }]), item("b", [{ course_id: "a2", note: "" }, { course_id: "b2", note: "" }])]);
  assert.deepEqual(selection.map(({ alternatives }) => alternatives.map(({ courseId }) => courseId)), [["a2", "a3"], ["b2"]]);
});

test("limits the number of alternatives per course", () => {
  const many = new Set(["a", ...Array.from({ length: 9 }, (_, index) => "x" + index)]);
  const [a] = validateCourseSelection({ courses: [item("a", Array.from({ length: 9 }, (_, index) => ({ course_id: "x" + index, note: "" })))] }, many, skills);
  assert.equal(a.alternatives.length, 5);
});

test("drops the whole group's slot when the student took any course of it", () => {
  const selection = pick([
    item("a", [{ course_id: "taken", note: "" }]),
    item("b", [{ course_id: "b2", note: "" }], { depends_on: ["a"] }),
    item("c", [], { depends_on: ["a", "b"] }),
  ]);
  const { selection: kept, satisfied } = dropSatisfiedGroups(selection, new Set(["taken"]));
  assert.deepEqual(satisfied, [{ courseId: "a", takenIds: ["taken"] }]);
  assert.deepEqual(kept.map(({ courseId, dependsOn }) => [courseId, dependsOn]), [["b", []], ["c", ["b"]]]);
  assert.deepEqual(dropSatisfiedGroups(pick([item("taken")]), new Set(["taken"])).selection, []);
  assert.equal(dropSatisfiedGroups(selection, new Set()).satisfied.length, 0);
});

test("swaps an alternative into the slot and keeps the original as an alternative", () => {
  const courses = [
    course("a", { priority: 1, orderReason: "打底", alternatives: [alt("a2", { note: "內容較淺", term: "spring", dependsOn: ["z"], notes: ["近年沒有開課紀錄"] }), alt("a3")] }),
    course("b", { dependsOn: ["a"] }),
  ];
  const swapped = swapAlternative(courses, "a", "a2");
  assert.deepEqual(swapped.map(({ id, dependsOn }) => [id, dependsOn]), [["a2", ["z"]], ["b", ["a2"]]]);
  const [slot] = swapped;
  assert.deepEqual([slot.skill, slot.priority, slot.orderReason, slot.reason, slot.term, slot.notes], ["程式", 1, "打底", "內容較淺", "spring", ["近年沒有開課紀錄"]]);
  assert.deepEqual(slot.alternatives.map(({ id, note }) => [id, note]), [["a", "原本推薦的課程"], ["a3", ""]]);
  assert.equal(courses[0].id, "a", "the input is not mutated");
  // Swapping back restores the original slot and the dependents.
  const back = swapAlternative(swapped, "a2", "a");
  assert.deepEqual(back.map(({ id, dependsOn }) => [id, dependsOn]), [["a", ["z"]], ["b", ["a"]]]);
});

test("ignores swaps to unknown alternatives or to a course already in the path", () => {
  const courses = [course("a", { alternatives: [alt("b")] }), course("b")];
  assert.equal(swapAlternative(courses, "a", "ghost"), courses);
  assert.equal(swapAlternative(courses, "ghost", "b"), courses);
  assert.equal(swapAlternative(courses, "a", "b"), courses);
});

test("replays a swap log and skips steps that no longer apply", () => {
  const courses = [course("a", { alternatives: [alt("a2")] }), course("b", { alternatives: [alt("b2")] })];
  assert.deepEqual(applySwaps(courses, [["a", "a2"], ["b", "b2"], ["a", "a2"], ["x", "y"]]).map(({ id }) => id), ["a2", "b2"]);
  assert.equal(applySwaps(courses, null).length, 2);
});

test("a swap moves the new course into the same place and warnings are checked again", () => {
  const terms = planTerms({ year: 115, semester: 2 }, 2);
  const courses = [course("a", { priority: 1, alternatives: [alt("a2", { term: "fall" })] }), course("b", { dependsOn: ["a"] })];
  const layout = layoutFromPlan(scheduleLearningPath(courses, terms, 9));
  assert.deepEqual(layout.terms, { "115-2": ["a"], "116-1": ["b"] });
  const swappedCourses = swapAlternative(courses, "a", "a2");
  const swappedLayout = replaceInLayout(layout, "a", "a2");
  assert.deepEqual(swappedLayout.terms, { "115-2": ["a2"], "116-1": ["b"] });
  const warnings = validateLayout(swappedLayout, swappedCourses, terms, 9);
  assert.deepEqual(Object.keys(warnings.courses), ["a2"]);
  assert.equal(warnings.courses.a2[0].kind, "term");
  assert.deepEqual(replaceInLayout({ terms: { x: ["a"] }, overflow: ["a", "q"] }, "a", "n"), { terms: { x: ["n"] }, overflow: ["n", "q"] });
});
