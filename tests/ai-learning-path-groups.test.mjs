import assert from "node:assert/strict";
import test from "node:test";
import { validateCourseSelection } from "../lib/ai-learning-path.ts";
import {
  PRESET_ALTERNATIVE_NOTE, buildBanList, buildTextStats, clusterSimilarCourses, compareTitles, courseGoalText, dropBannedCourses, mergePresetAlternatives, parseCourseTitle,
  planCandidateSlots, textSimilarity,
} from "../lib/ai-learning-path-groups.ts";

const c = (id, title, extra = {}) => ({ id, title, program: "大學部", topics: ["程式與軟體"], goals: "", ...extra });
const intro = [
  c("p1", "程式設計", { topics: ["程式與軟體", "資料與 AI", "設計與創新"], goals: "學習 Python 資料處理" }),
  c("p2", "程式設計概論", { topics: ["程式與軟體", "設計與創新"], goals: "認識 Java 物件與演算法的基本概念" }),
  c("p3", "計算機程式設計（一）", { topics: ["程式與軟體", "設計與創新"], goals: "以 C 語言學習程式語法與流程控制的基本概念" }),
  c("p4", "程式設計一", { topics: ["程式與軟體", "政策、法律與治理", "設計與創新"], goals: "學習基本程式語法與流程控制" }),
];
const stats = buildTextStats([...intro.map(courseGoalText), ...Array.from({ length: 40 }, (_, index) => "其他 主題" + index + " 內容" + (index * 7))]);
// Real statistics come from thousands of courses; filler keeps the tiny corpus from zeroing every weight.
const filler = Array.from({ length: 40 }, (_, index) => "其他課程 主題" + index + " 內容" + (index * 7) + " 練習");
const clusterOf = (courses) => clusterSimilarCourses(courses, buildTextStats([...courses.map(courseGoalText), ...filler]));

test("titles drop series numbers but keep the level", () => {
  assert.deepEqual(parseCourseTitle("計算機程式設計（一）"), { ...parseCourseTitle("計算機程式設計（一）"), base: "計算機程式設計", level: 1 });
  assert.equal(parseCourseTitle("計算機程式設計（二）").level, 2);
  assert.equal(parseCourseTitle("程式設計概論").base, "程式設計");
  assert.equal(parseCourseTitle("程式設計一").base, "程式設計");
  assert.equal(parseCourseTitle("程式設計實習").lab, true);
  assert.equal(parseCourseTitle("ＰＹＴＨＯＮ　程式設計").base, parseCourseTitle("python程式設計").base);
});

test("different levels of one series, labs and tiers never match", () => {
  assert.equal(compareTitles(c("a", "計算機程式設計（一）"), c("b", "計算機程式設計（二）")), null);
  assert.equal(compareTitles(c("a", "微積分（二）"), c("b", "微積分（三）")), null);
  assert.equal(compareTitles(c("a", "程式設計"), c("b", "程式設計實習")), null);
  assert.equal(compareTitles(c("a", "初級會計學"), c("b", "中級會計學")), null);
  assert.equal(compareTitles(c("a", "程式設計"), c("b", "程式設計", { program: "研究所" })), null);
  assert.equal(compareTitles(c("a", "經濟學"), c("b", "經濟")), null);
  assert.equal(compareTitles(c("a", "程式設計"), c("b", "程式設計概論")), "same");
  assert.equal(compareTitles(c("a", "計算機程式設計（一）"), c("b", "程式設計")), "alike");
  assert.equal(compareTitles(c("a", "微積分（一）"), c("b", "微積分")), "same");
});

test("goal similarity: the same text is 1, unrelated text is near 0, missing text is 0", () => {
  const local = buildTextStats(["機器學習 模型 訓練", "會計 帳務 報表", "行銷 品牌 策略"]);
  assert.ok(textSimilarity("機器學習 模型 訓練", "機器學習 模型 訓練", local) > 0.99);
  assert.ok(textSimilarity("機器學習 模型 訓練", "會計 帳務 報表", local) < 0.1);
  assert.equal(textSimilarity("", "會計 帳務 報表", local), 0);
  assert.match(courseGoalText({ goals: "短", description: "補充說明" }), /補充說明/);
});

test("intro programming courses group when their topics agree, even with different goal text", () => {
  const result = clusterSimilarCourses(intro, stats);
  assert.equal(result.groups.length, 1);
  assert.deepEqual([...result.groups[0]].sort(), ["p1", "p2", "p3", "p4"]);
});

test("a sequel stays out of the intro group", () => {
  const result = clusterOf([...intro, c("p5", "計算機程式設計（二）", { goals: "以 C 語言學習指標與資料結構" })]);
  assert.ok(!result.groups.flat().includes("p5"));
  assert.ok(!result.pairs.some(({ a, b }) => a === "p5" || b === "p5"));
});

test("identical goals group generic seminar titles, different goals do not", () => {
  const same = clusterOf([c("s1", "研究方法", { goals: "培養量化研究設計與資料分析能力", topics: ["其他領域"] }), c("s2", "研究方法", { goals: "培養量化研究設計與資料分析能力", topics: ["其他領域"] })]);
  assert.equal(same.groups.length, 1);
  const different = clusterOf([
    c("s1", "研究方法", { goals: "培養量化研究設計與資料分析能力", topics: ["資料與 AI"] }),
    c("s2", "研究方法", { goals: "學習質性訪談與田野觀察", topics: ["資料與 AI"] }),
  ]);
  assert.equal(different.groups.length, 0);
  assert.equal(different.pairs.length, 1);
  assert.equal(different.pairs[0].verdict, "none");
});

test("title match with weak evidence is a possible pair, not a group", () => {
  const result = clusterOf([
    c("t1", "統計學", { goals: "介紹機率與推論統計", topics: ["資料與 AI"] }),
    c("t2", "統計學概論", { goals: "公共行政研究常用的統計方法", topics: ["政策、法律與治理"] }),
  ]);
  assert.equal(result.groups.length, 0);
  assert.equal(result.pairs[0].verdict, "possible");
  const loose = clusterOf([c("t1", "統計學", { goals: "介紹機率與推論統計", topics: ["資料與 AI"] }), c("t2", "行政統計學", { goals: "公共行政研究常用的統計方法", topics: ["政策、法律與治理"] })]);
  assert.equal(loose.pairs[0].verdict, "none");
});

test("slots keep the best-ranked member of a group as the representative", () => {
  const clusters = { groups: [["p1", "p2", "p3"], ["h1", "h2"]], pairs: [] };
  const result = planCandidateSlots(["x", "h2", "p2", "h1", "y"], clusters);
  assert.deepEqual(result.slots, [{ id: "x", alternatives: [] }, { id: "h2", alternatives: ["h1"] }, { id: "p2", alternatives: [] }, { id: "y", alternatives: [] }]);
});

test("possible pairs become hints between slots, never within a slot or toward missing courses", () => {
  const clusters = {
    groups: [["a", "a2"]],
    pairs: [
      { a: "a", b: "a2", titles: "same", score: 0.5, verdict: "group" },
      { a: "a2", b: "b", titles: "alike", score: 0.1, verdict: "possible" },
      { a: "b", b: "gone", titles: "alike", score: null, verdict: "possible" },
      { a: "a", b: "a2", titles: "same", score: 0.1, verdict: "possible" },
    ],
  };
  const { hints } = planCandidateSlots(["a", "a2", "b"], clusters);
  assert.deepEqual(hints.get("a"), ["b"]);
  assert.deepEqual(hints.get("b"), ["a"]);
});

test("ban list: taken courses and direct high-confidence equivalents of taken courses", () => {
  const pairs = [
    { a: "c1", b: "t1", verdict: "group" },
    { a: "t2", b: "c1", verdict: "group" },
    { a: "c2", b: "t1", verdict: "possible" },
    { a: "c3", b: "c1", verdict: "group" },
    { a: "c4", b: "c5", verdict: "group" },
    { a: "t1", b: "t2", verdict: "group" },
  ];
  const banned = buildBanList(["c1", "c2", "c3", "c4", "c5", "t3"], new Set(["t1", "t2", "t3"]), pairs);
  assert.deepEqual([...banned.keys()].sort(), ["c1", "t3"]);
  assert.deepEqual(banned.get("c1"), { id: "c1", kind: "equivalent", takenIds: ["t1", "t2"] });
  assert.equal(banned.get("t3").kind, "taken");
  assert.equal(buildBanList(["c1"], new Set(), pairs).size, 0);
});

test("banned courses never survive in a selection or in alternatives", () => {
  const selection = [
    { courseId: "a", alternatives: [{ courseId: "x", note: "" }, { courseId: "b", note: "" }] },
    { courseId: "x", alternatives: [] },
  ];
  const result = dropBannedCourses(selection, new Set(["x"]));
  assert.deepEqual(result, [{ courseId: "a", alternatives: [{ courseId: "b", note: "" }] }]);
});

test("preset alternatives are added after the model's choice and the cap applies", () => {
  const selection = [
    { courseId: "a", alternatives: [{ courseId: "z", note: "模型" }, { courseId: "p", note: "預設重複" }] },
    { courseId: "b", alternatives: [] },
  ];
  const merged = mergePresetAlternatives(selection, new Map([["a", ["p", "q", "b"]]]), 3);
  assert.deepEqual(merged[0].alternatives.map(({ courseId }) => courseId), ["p", "q", "z"]);
  assert.equal(merged[0].alternatives[0].note, PRESET_ALTERNATIVE_NOTE);
  assert.deepEqual(merged[1].alternatives, []);
  assert.equal(mergePresetAlternatives(selection, new Map([["a", ["p", "q", "r", "s"]]]), 2)[0].alternatives.length, 2);
});

test("the model may list preset alternatives, but may not pick them as primary courses", () => {
  const skills = [{ name: "程式", keywords: ["程式"], priority: 1 }];
  const entry = (id, alternatives = []) => ({ course_id: id, skill: "程式", reason: "適合", order_reason: "先修", depends_on: [], priority: 1, alternatives });
  const primary = new Set(["a", "b"]);
  const pool = new Set(["a", "b", "a2"]);
  const result = validateCourseSelection({ courses: [entry("a", [{ course_id: "a2", note: "可換" }]), entry("a2")] }, primary, skills, pool);
  assert.equal(result.length, 1);
  assert.deepEqual(result[0].alternatives.map(({ courseId }) => courseId), ["a2"]);
});
