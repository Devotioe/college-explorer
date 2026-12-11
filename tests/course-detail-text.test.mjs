import assert from "node:assert/strict";
import test from "node:test";
import { getCourseDetailText, getEnglishCourseHighlights, getReviewedCourseHighlights, getReviewedEnglishDescription } from "../lib/course-detail-text.ts";

test("restores the complete NCCU text for a locally bootstrapped course", () => {
  const text = getCourseDetailText("nccu-306049001", {
    description: "First programming course for MIS majors, designed for students with little or no programming experience.",
    objectives: "",
  });
  assert.ok(text.description.length > 600);
  assert.match(text.description, /Java/i);
  assert.match(text.objectives, /Eclipse IDE/);
  assert.match(text.objectives, /JavaDoc/);
});

test("preserves independently updated database text and handles absent fields", () => {
  assert.deepEqual(getCourseDetailText("nccu-306049001", {
    description: "教師補充了本學期的新內容。",
    objectives: "能測試並解釋自己的程式。",
  }), { description: "教師補充了本學期的新內容。", objectives: "能測試並解釋自己的程式。" });
  assert.deepEqual(getCourseDetailText("nthu-missing", { description: null, objectives: null }), {
    description: "", objectives: "",
  });
});

test("uses reviewed highlights only when the available source still matches the reviewed text", () => {
  const id = "nccu-306049001";
  const source = getCourseDetailText(id, {});
  const highlights = getReviewedCourseHighlights(id, source);
  assert.equal(highlights.descriptionPoints.length, 3);
  assert.match(highlights.objectivePoints.join(" "), /JavaDoc/);
  assert.equal(getReviewedCourseHighlights(id, { ...source, objectives: "本學期已更換教材。" }), undefined);
});

test("uses English highlights for Arabic Calligraphy and retains the Arabic source", () => {
  const id = "nccu-502078031";
  const source = getCourseDetailText(id, {});
  const highlights = getEnglishCourseHighlights(id, source);
  assert.match(source.description, /الخط العربي/u);
  assert.match(source.objectives, /الحروف/u);
  assert.equal(highlights.descriptionLanguage, "en");
  assert.equal(highlights.objectiveLanguage, "en");
  assert.match(highlights.descriptionPoints.join(" "), /Arabic calligraphy/);
  assert.match(highlights.objectivePoints.join(" "), /letter formation/);
  assert.equal(getReviewedEnglishDescription(id, source.description), highlights.descriptionPoints.join(" "));
  assert.equal(getReviewedEnglishDescription(id, "This semester covers a different topic."), undefined);
  assert.equal(getReviewedEnglishDescription(id, ""), undefined);
  assert.equal(getEnglishCourseHighlights(id, { ...source, objectives: "New learning outcomes." }).objectivePoints, undefined);
});

test("can translate objectives while keeping a Chinese introduction in the source language", () => {
  const id = "nccu-599911001";
  const source = getCourseDetailText(id, {});
  const highlights = getEnglishCourseHighlights(id, source);
  assert.equal(highlights.descriptionPoints, undefined);
  assert.equal(getReviewedEnglishDescription(id, source.description), undefined);
  assert.match(highlights.objectivePoints.join(" "), /Brazilian culture/);
});
