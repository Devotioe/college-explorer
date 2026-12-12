import assert from "node:assert/strict";
import test from "node:test";
import { planTerms, scheduleLearningPath, validateCourseSelection } from "../lib/ai-learning-path.ts";
import {
  OVERFLOW_ID, findContainer, layoutFromPlan, moveCourse, reconcileLayout, validateLayout,
} from "../lib/ai-learning-path-layout.ts";

function course(id, properties = {}) {
  return { id, code: id, title: id, credits: 3, department: "", skill: "程式", reason: "", priority: 2, dependsOn: [], term: "either", notes: [], ...properties };
}
const terms = planTerms({ year: 115, semester: 2 }, 3);
const layout = { terms: { "115-2": ["a", "b"], "116-1": ["c"], "116-2": [] }, overflow: ["d"] };

test("keeps the ordering reason from the model and trims it", () => {
  const skills = [{ name: "程式", keywords: ["程式"], priority: 1 }];
  const [selection] = validateCourseSelection({ courses: [
    { course_id: "a", skill: "程式", reason: "適合", order_reason: "  需先具備程式基礎  ", depends_on: [], priority: 1 },
  ] }, new Set(["a"]), skills);
  assert.equal(selection.orderReason, "需先具備程式基礎");
  const [missing] = validateCourseSelection({ courses: [{ course_id: "a", skill: "程式", reason: "適合", depends_on: [], priority: 1 }] }, new Set(["a"]), skills);
  assert.equal(missing.orderReason, "");
});

test("builds a layout from a scheduled plan", () => {
  const plan = scheduleLearningPath([course("a"), course("b", { dependsOn: ["a"] }), course("c", { priority: 3 })], terms.slice(0, 2), 3);
  assert.deepEqual(layoutFromPlan(plan), { terms: { "115-2": ["a"], "116-1": ["b"] }, overflow: ["c"] });
});

test("reorders inside a semester", () => {
  assert.deepEqual(moveCourse(layout, "a", "b").terms["115-2"], ["b", "a"]);
  assert.equal(moveCourse(layout, "a", "a"), layout);
  assert.equal(moveCourse(layout, "b", "b"), layout);
});

test("moves between semesters, to an empty semester and to and from the overflow list", () => {
  const moved = moveCourse(layout, "a", "c");
  assert.deepEqual([moved.terms["115-2"], moved.terms["116-1"]], [["b"], ["a", "c"]]);
  assert.deepEqual(moveCourse(layout, "b", "116-2").terms["116-2"], ["b"]);
  const toOverflow = moveCourse(layout, "c", OVERFLOW_ID);
  assert.deepEqual([toOverflow.terms["116-1"], toOverflow.overflow], [[], ["d", "c"]]);
  const fromOverflow = moveCourse(layout, "d", "a");
  assert.deepEqual([fromOverflow.overflow, fromOverflow.terms["115-2"]], [[], ["d", "a", "b"]]);
  assert.equal(findContainer(fromOverflow, "d"), "115-2");
  assert.equal(findContainer(layout, "116-2"), "116-2");
  assert.equal(layout.terms["115-2"].length, 2, "the original layout is not mutated");
});

test("ignores moves of unknown ids or onto the course's own container header", () => {
  assert.equal(moveCourse(layout, "ghost", "a"), layout);
  assert.equal(moveCourse(layout, "a", "ghost"), layout);
  assert.equal(moveCourse(layout, "115-2", "a"), layout);
});

test("reconciles stored layouts with the current course list", () => {
  const fixed = reconcileLayout({ terms: { "115-2": ["a", "gone", "a"], "old-term": ["b"] }, overflow: ["c"] }, [{ id: "a" }, { id: "c" }, { id: "new" }], terms);
  assert.deepEqual(fixed, { terms: { "115-2": ["a"], "116-1": [], "116-2": [] }, overflow: ["c", "new"] });
  assert.equal(reconcileLayout(null, [], terms), null);
  assert.equal(reconcileLayout({ terms: {} }, [], terms), null);
});

test("warns when a prerequisite is in the same or a later semester, or still in the overflow list", () => {
  const courses = [course("a"), course("b", { dependsOn: ["a"] }), course("c", { dependsOn: ["a"] }), course("d", { dependsOn: ["a"] })];
  const check = (placement) => validateLayout(placement, courses, terms, 9).courses;
  assert.deepEqual(check({ terms: { "115-2": ["a"], "116-1": ["b"], "116-2": [] }, overflow: ["c", "d"] }), {});
  assert.match(check({ terms: { "115-2": ["a", "b"], "116-1": [], "116-2": [] }, overflow: ["c", "d"] }).b[0].message, /同一學期/);
  assert.match(check({ terms: { "115-2": [], "116-1": ["b"], "116-2": ["a"] }, overflow: ["c", "d"] }).b[0].message, /之後/);
  assert.match(check({ terms: { "115-2": ["b"], "116-1": [], "116-2": [] }, overflow: ["a", "c", "d"] }).b[0].message, /延伸選修/);
  assert.equal(check({ terms: { "115-2": [], "116-1": [], "116-2": [] }, overflow: ["a", "b", "c", "d"] }).b, undefined);
});

test("warns when a semester is over the credit cap, but not for a single large course", () => {
  const courses = [course("a"), course("b"), course("big", { credits: 6 })];
  const over = validateLayout({ terms: { "115-2": ["a", "b"], "116-1": ["big"], "116-2": [] }, overflow: [] }, courses, terms, 3);
  assert.deepEqual(Object.keys(over.terms), ["115-2"]);
  assert.equal(over.terms["115-2"][0].kind, "credits");
  assert.equal(over.count, 1);
  assert.equal(validateLayout({ terms: { "115-2": ["a", "b"], "116-1": [], "116-2": [] }, overflow: ["big"] }, courses, terms, 6).count, 0);
});

test("warns when a course is placed in a semester it is usually not offered", () => {
  const courses = [course("fall", { term: "fall" }), course("spring", { term: "spring" }), course("any")];
  const warnings = validateLayout({ terms: { "115-2": ["fall", "any"], "116-1": ["spring"], "116-2": [] }, overflow: [] }, courses, terms, 9).courses;
  assert.deepEqual(Object.keys(warnings).sort(), ["fall", "spring"]);
  assert.equal(warnings.fall[0].kind, "term");
  assert.match(warnings.fall[0].message, /上學期/);
  assert.equal(validateLayout({ terms: { "115-2": ["spring"], "116-1": ["fall"], "116-2": [] }, overflow: [] }, courses, terms, 9).count, 0);
});

test("the scheduler's own output never produces warnings", () => {
  const courses = [course("a", { term: "spring", priority: 1 }), course("b", { dependsOn: ["a"], term: "fall" }), course("c", { dependsOn: ["b"] }), course("d", { priority: 3 })];
  const plan = scheduleLearningPath(courses, terms, 6);
  assert.equal(validateLayout(layoutFromPlan(plan), courses, terms, 6).count, 0);
});
