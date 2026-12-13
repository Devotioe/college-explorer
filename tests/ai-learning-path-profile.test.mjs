import assert from "node:assert/strict";
import test from "node:test";
import { validateSkillPlan } from "../lib/ai-learning-path.ts";
import { describeBackground, formatTakenBackground, isFoundationTitle, skipFoundationCandidates } from "../lib/ai-learning-path-profile.ts";

test("the background text is the taken courses only, empty without them", () => {
  assert.equal(describeBackground(""), "");
  assert.equal(describeBackground("程式設計（85）"), "學生背景：\n已修課程（成績）：程式設計（85）");
});

test("taken background lists each course once, with short grades, up to the limit", () => {
  const rows = [{ name: "程式設計", grade: "85" }, { name: "程式設計", grade: "90" }, { name: "微積分（一）", grade: "A+" }, { name: "通過", grade: "通過 / Pass" }, { name: " ", grade: "80" }];
  assert.equal(formatTakenBackground(rows), "程式設計（85）、微積分(一)（A+）、通過");
  assert.equal(formatTakenBackground(rows, 1), "程式設計（85）");
  assert.equal(formatTakenBackground([]), "");
});

test("foundation titles", () => {
  for (const title of ["程式設計概論", "資料科學導論", "初級會計學", "基礎程式設計", "程式設計一", "微積分（一）", "Introduction to AI"]) assert.equal(isFoundationTitle(title), true, title);
  for (const title of ["資料結構", "物件導向程式設計", "計算機程式設計（二）", "機器學習", "統計學（二）", "人機互動設計"]) assert.equal(isFoundationTitle(title), false, title);
});

test("foundation courses are skipped only for skills the student already has a base in", () => {
  const course = (titleZh, skills) => ({ course: { titleZh }, skills });
  const candidates = [course("程式設計概論", ["程式"]), course("資料結構", ["程式"]), course("設計概論", ["設計"]), course("統計學", ["程式", "設計"]), course("基礎統計", ["程式", "設計"])];
  const skills = [{ name: "程式", keywords: [], priority: 1, level: "有基礎" }, { name: "設計", keywords: [], priority: 2, level: "入門" }];
  assert.deepEqual(skipFoundationCandidates(candidates, skills, 1).map(({ course }) => course.titleZh), ["資料結構", "設計概論", "統計學", "基礎統計"]);
  // a skill-less list or too few leftovers keeps everything
  assert.equal(skipFoundationCandidates(candidates, skills, 5).length, 5);
  assert.equal(skipFoundationCandidates(candidates, [{ name: "程式", keywords: [], priority: 1 }], 1).length, 5);
});

test("skill plan keeps a valid level and its basis, and ignores an unknown level", () => {
  const skills = validateSkillPlan({ skills: [
    { name: "程式", keywords: ["程式設計"], priority: 1, current_level: "有基礎", level_basis: "修過程式設計（85）" },
    { name: "設計", keywords: ["設計思考"], priority: 2, current_level: "大師", level_basis: "?" },
    { name: "統計", keywords: ["統計"], priority: 3 },
  ] });
  assert.deepEqual(skills.map(({ level }) => level), ["有基礎", undefined, undefined]);
  assert.equal(skills[0].levelBasis, "修過程式設計(85)");
  assert.equal(skills[1].levelBasis, undefined);
});
