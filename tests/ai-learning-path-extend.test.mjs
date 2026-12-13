import assert from "node:assert/strict";
import test from "node:test";
import {
  currentPathInstructions, describeCurrentPath, extendLearningPath, mergeSkills, parsePlanTerm, planTerms, sanitizeCurrentPath,
  scheduleLearningPath, validateCourseSelection, validateStageOne,
} from "../lib/ai-learning-path.ts";
import { signToken, verifyToken } from "../lib/ai-learning-path-token.ts";

const terms = planTerms(parsePlanTerm("115-1"), 4); // 115-1, 115-2, 116-1, 116-2
const course = (id, extra = {}) => ({
  id, code: id, title: "課程" + id, credits: 3, department: "系", level: "大學部", dependsOn: [], term: "either", notes: [],
  skill: "能力", reason: "", orderReason: "", priority: 2, alternatives: [], ...extra,
});
const stageSkill = (name, extra = {}) => ({ name, keywords: [name + "課"], priority: 1, current_level: "入門", level_basis: "依據", level_confident: false, ...extra });
const question = (skill) => ({ skill, question: "你做過什麼？", options: [{ label: "沒有", level: "入門" }, { label: "做過", level: "有基礎" }] });
const existing = [{ name: "資料分析", keywords: ["資料分析"], priority: 1, level: "有基礎", levelBasis: "修過統計", confident: true }];

// --- stage one: mode decision ---

test("without a current path the mode is always replace, whatever the model says", () => {
  const result = validateStageOne({ skills: [stageSkill("程式")], questions: [], mode: "extend", mode_reason: "x" }, true);
  assert.equal(result.mode, "replace");
  assert.equal(result.modeReason, "");
});

test("with a current path the model decides; anything that is not extend counts as replace", () => {
  const options = { current: true, existing };
  const extend = validateStageOne({ skills: [stageSkill("資料庫")], questions: [], mode: "extend", mode_reason: " 想補資料庫 " }, true, options);
  assert.deepEqual([extend.mode, extend.modeReason], ["extend", "想補資料庫"]);
  assert.equal(validateStageOne({ skills: [stageSkill("遊戲")], questions: [], mode: "replace", mode_reason: "換目標" }, true, options).mode, "replace");
  assert.equal(validateStageOne({ skills: [stageSkill("遊戲")], questions: [], mode: "merge" }, true, options).mode, "replace");
  assert.equal(validateStageOne({ skills: [stageSkill("遊戲")], questions: [] }, true, options).mode, "replace");
  assert.equal(validateStageOne({ skills: [stageSkill("遊戲")], mode: "extend", mode_reason: "x".repeat(500) }, true, options).modeReason.length, 160);
});

test("a forced mode wins over the model and says so", () => {
  const options = { current: true, existing };
  const forcedReplace = validateStageOne({ skills: [stageSkill("資料庫")], questions: [], mode: "extend", mode_reason: "加課" }, true, { ...options, forcedMode: "replace" });
  assert.deepEqual([forcedReplace.mode, forcedReplace.modeReason], ["replace", "使用者指定"]);
  const forcedExtend = validateStageOne({ skills: [stageSkill("資料庫")], questions: [], mode: "replace" }, true, { ...options, forcedMode: "extend" });
  assert.deepEqual([forcedExtend.mode, forcedExtend.modeReason], ["extend", "使用者指定"]);
  assert.match(currentPathInstructions("extend"), /延伸/u);
  assert.match(currentPathInstructions("replace"), /換新目標/u);
  assert.match(currentPathInstructions(), /extend/u);
});

test("extend keeps the level of a skill that is already on the path and asks only about new skills", () => {
  const value = {
    skills: [stageSkill("資料分析"), stageSkill("資料庫")],
    questions: [question("資料分析"), question("資料庫")], mode: "extend", mode_reason: "補資料庫",
  };
  const { skills, questions } = validateStageOne(value, false, { current: true, existing });
  assert.deepEqual(skills.map(({ name, level, confident }) => [name, level, confident]), [["資料分析", "有基礎", true], ["資料庫", "入門", false]]);
  assert.deepEqual(questions.map(({ skill }) => skill), ["資料庫"]);
  // Replacing starts over: the old levels do not carry over.
  const replaced = validateStageOne({ ...value, mode: "replace" }, false, { current: true, existing });
  assert.deepEqual(replaced.questions.map(({ skill }) => skill), ["資料分析", "資料庫"]);
});

test("mergeSkills keeps the existing skills untouched, adds keywords to a same-named one and appends new ones", () => {
  const merged = mergeSkills(existing, [
    { name: " 資料分析 ", keywords: ["統計圖表"], priority: 1 }, { name: "資料庫", keywords: ["SQL"], priority: 2 },
  ]);
  assert.deepEqual(merged.map(({ name }) => name), ["資料分析", "資料庫"]);
  assert.deepEqual(merged[0].keywords, ["資料分析", "統計圖表"]);
  assert.equal(merged[0].level, "有基礎");
  assert.deepEqual(existing[0].keywords, ["資料分析"]);
  const many = Array.from({ length: 20 }, (_, index) => ({ name: "技能" + index, keywords: ["技能"], priority: 2 }));
  assert.equal(mergeSkills(existing, many).length, 12);
});

// --- the current path sent by the client ---

const real = (id) => /^C\d+$/u.test(id);
const currentPath = (extra = {}) => ({
  goal: "我想做資料分析", startTerm: "115-1",
  skills: [{ name: "資料分析", keywords: ["資料分析"], priority: 1, level: "有基礎", levelBasis: "修過統計" }],
  layout: { terms: { "115-1": ["C1", "C2"], "115-2": ["C3"] }, overflow: ["C4"] }, ...extra,
});

test("the current path is checked: real unique course ids, valid terms, a goal", () => {
  const ok = sanitizeCurrentPath(currentPath(), real);
  assert.equal(ok.ok, true);
  assert.deepEqual(ok.current.layout, currentPath().layout);
  for (const bad of [
    currentPath({ layout: { terms: { "115-1": ["C1", "NOPE"] }, overflow: [] } }),
    currentPath({ layout: { terms: { "115-1": ["C1"] }, overflow: ["C1"] } }),
    currentPath({ layout: { terms: { "第一學期": ["C1"] }, overflow: [] } }),
    currentPath({ layout: { terms: { "115-1": [] }, overflow: [] } }),
    currentPath({ layout: { terms: {}, overflow: "C1" } }),
    currentPath({ startTerm: "now" }), currentPath({ goal: " " }), null, "path",
  ]) assert.equal(sanitizeCurrentPath(bad, real).ok, false);
  const many = Array.from({ length: 61 }, (_, index) => "C" + index);
  assert.equal(sanitizeCurrentPath(currentPath({ layout: { terms: { "115-1": many }, overflow: [] } }), real).ok, false);
});

test("current path text is cleaned and capped before it can reach a prompt", () => {
  const { current } = sanitizeCurrentPath(currentPath({
    goal: "目標\n\n" + "長".repeat(500),
    skills: [{ name: "資料分析", keywords: ["a", "有效關鍵字"], priority: 9, level: "大師" }, { name: "資料分析" }, 7, { name: "".padEnd(3) }],
  }), real);
  assert.ok(current.goal.length <= 300 && !current.goal.includes("\n"));
  assert.deepEqual(current.skills.map(({ name, keywords, priority, level }) => [name, keywords, priority, level]), [["資料分析", ["有效關鍵字"], 3, undefined]]);
});

test("the summary lists goal, skills with levels, and the courses of each semester with their ids", () => {
  const { current } = sanitizeCurrentPath(currentPath(), real);
  const text = describeCurrentPath(current, (id) => "名稱" + id);
  assert.match(text, /目標：我想做資料分析/u);
  assert.match(text, /資料分析（有基礎）/u);
  assert.match(text, /115-1：C1 名稱C1、C2 名稱C2/u);
  assert.match(text, /延伸選修：C4 名稱C4/u);
});

// --- scheduling new courses around fixed ones ---

const where = (layout, id) => Object.entries(layout.terms).find(([, ids]) => ids.includes(id))?.[0] ?? (layout.overflow.includes(id) ? "overflow" : undefined);

test("fixed courses never move, even when a plain schedule would place them elsewhere", () => {
  // C3 needs C1, but the student parked both in odd places by hand.
  const fixed = [course("F1"), course("F2", { dependsOn: ["F1"] }), course("F3", { term: "spring" }), course("F4")];
  const layout = { terms: { "115-1": ["F2"], "115-2": [], "116-1": ["F3", "F1"], "116-2": [] }, overflow: ["F4"] };
  const result = extendLearningPath(fixed, layout, [course("N1"), course("N2"), course("N3")], terms, 9);
  for (const [id, expected] of [["F2", "115-1"], ["F3", "116-1"], ["F1", "116-1"], ["F4", "overflow"]]) assert.equal(where(result.layout, id), expected);
  assert.deepEqual(result.layout.terms["116-1"].slice(0, 2), ["F3", "F1"]);
  assert.equal(result.layout.overflow[0], "F4");
  // Everything is accounted for exactly once.
  const all = [...Object.values(result.layout.terms).flat(), ...result.layout.overflow];
  assert.deepEqual([...all].sort(), ["F1", "F2", "F3", "F4", "N1", "N2", "N3"]);
});

test("new courses only use the capacity that is left in each semester", () => {
  const fixed = [course("F1"), course("F2"), course("F3")]; // 115-1 has 6/9 credits, 115-2 has 3/9
  const layout = { terms: { "115-1": ["F1", "F2"], "115-2": ["F3"], "116-1": [], "116-2": [] }, overflow: [] };
  const added = ["N1", "N2", "N3", "N4", "N5"].map((id) => course(id));
  const result = extendLearningPath(fixed, layout, added, terms, 9);
  const credits = (ids) => ids.length * 3;
  for (const term of terms) assert.ok(credits(result.layout.terms[term.term]) <= 9, term.term);
  assert.equal(result.layout.terms["115-1"].length, 3); // only one more fits
  assert.equal(result.layout.terms["115-1"].filter((id) => id.startsWith("N")).length, 1);
  assert.equal(result.overflow.length, 0);
});

test("what does not fit goes to overflow with a reason, after the fixed overflow", () => {
  const fixed = [course("F1"), course("F2")];
  const layout = { terms: { "115-1": ["F1"], "115-2": ["F2"], "116-1": [], "116-2": [] }, overflow: [] };
  const added = Array.from({ length: 6 }, (_, index) => course("N" + index)); // 4 semesters x 1 slot (cap 3) minus 2 used
  const result = extendLearningPath(fixed, layout, added, terms, 3);
  assert.equal(result.layout.terms["116-1"].length + result.layout.terms["116-2"].length, 2);
  assert.equal(result.layout.overflow.length, 4);
  assert.ok(result.overflow.every(({ overflowReason, explanation }) => overflowReason === "credits" && explanation));
  assert.match(result.notes.join(" "), /4 門課/u);
});

test("a new course waits for the fixed prerequisite and respects its offering term", () => {
  const fixed = [course("F1")];
  const layout = { terms: { "115-1": [], "115-2": ["F1"], "116-1": [], "116-2": [] }, overflow: [] };
  const result = extendLearningPath(fixed, layout, [
    course("N1", { dependsOn: ["F1"] }), course("N2", { dependsOn: ["F1"], term: "spring" }),
  ], terms, 9);
  assert.equal(where(result.layout, "N1"), "116-1");
  assert.equal(where(result.layout, "N2"), "116-2");
  // A prerequisite that stays in the overflow list is never satisfied.
  const blocked = extendLearningPath(fixed, { terms: { "115-1": [], "115-2": [], "116-1": [], "116-2": [] }, overflow: ["F1"] }, [course("N1", { dependsOn: ["F1"] })], terms, 9);
  assert.equal(where(blocked.layout, "F1"), "overflow");
  assert.equal(where(blocked.layout, "N1"), "overflow");
  assert.equal(blocked.overflow[0].overflowReason, "prerequisite");
});

test("a fixed course whose semester no longer exists stays in the overflow list", () => {
  const fixed = [course("F1"), course("F2")];
  const layout = { terms: { "115-1": ["F1"], "118-2": ["F2"] }, overflow: [] };
  const result = extendLearningPath(fixed, layout, [course("N1")], terms, 9);
  assert.equal(where(result.layout, "F1"), "115-1");
  assert.equal(where(result.layout, "F2"), "overflow");
  assert.ok(result.layout.terms["115-1"].includes("N1"));
});

test("a course already on the path is not added twice, and without additions the layout is unchanged", () => {
  const fixed = [course("F1"), course("F2")];
  const layout = { terms: { "115-1": ["F2", "F1"], "115-2": [], "116-1": [], "116-2": [] }, overflow: [] };
  const same = extendLearningPath(fixed, layout, [], terms, 9);
  assert.deepEqual(same.layout, layout);
  const twice = extendLearningPath(fixed, layout, [course("F1"), course("N1")], terms, 9);
  assert.equal([...Object.values(twice.layout.terms).flat(), ...twice.layout.overflow].filter((id) => id === "F1").length, 1);
});

test("scheduleLearningPath without locked courses behaves as before", () => {
  const courses = [course("A"), course("B", { dependsOn: ["A"] })];
  const plan = scheduleLearningPath(courses, terms, 9);
  assert.deepEqual(plan.terms.map(({ courses: list }) => list.map(({ id }) => id)), [["A"], ["B"], [], []]);
});

// --- course selection while extending ---

test("new courses may depend on fixed courses, but not on unknown ones", () => {
  const value = { courses: [{ course_id: "N1", skill: "資料庫", depends_on: ["F1", "X9", "N1"], reason: "r", order_reason: "o", priority: 1, alternatives: [] }] };
  const [selection] = validateCourseSelection(value, new Set(["N1"]), [{ name: "資料庫", keywords: ["a"], priority: 1 }], undefined, new Set(["F1"]));
  assert.deepEqual(selection.dependsOn, ["F1"]);
  const [plain] = validateCourseSelection(value, new Set(["N1"]), [{ name: "資料庫", keywords: ["a"], priority: 1 }]);
  assert.deepEqual(plain.dependsOn, []);
  // A fixed course is not a candidate, so the model cannot pick it again.
  assert.equal(validateCourseSelection({ courses: [{ course_id: "F1", skill: "資料庫" }] }, new Set(["N1"]), [{ name: "資料庫", keywords: ["a"], priority: 1 }]).length, 0);
});

// --- the signed token covers the decision and the current path ---

const retag = (token, change) => {
  const [body, signature] = token.split(".");
  const json = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
  return Buffer.from(JSON.stringify(change(json))).toString("base64url") + "." + signature;
};

test("mode, reason and the current path round-trip through the token and cannot be edited", async () => {
  const { current } = sanitizeCurrentPath(currentPath(), real);
  const payload = { goal: "再加資料庫", user: "u1", skills: [], questions: [], usage: [], mode: "extend", modeReason: "補資料庫", current };
  const token = await signToken(payload, "secret", 1_000, 60_000);
  const verified = await verifyToken(token, "secret", 2_000);
  assert.deepEqual([verified.mode, verified.modeReason], ["extend", "補資料庫"]);
  assert.deepEqual(verified.current, current);
  const edits = [
    (json) => ({ ...json, mode: "replace" }),
    (json) => ({ ...json, modeReason: "別的原因" }),
    (json) => ({ ...json, current: { ...json.current, layout: { terms: { "115-1": ["C9"] }, overflow: [] } } }),
    (json) => Object.fromEntries(Object.entries(json).filter(([key]) => key !== "current")),
  ];
  for (const edit of edits) assert.equal(await verifyToken(retag(token, edit), "secret", 2_000), null);
});
