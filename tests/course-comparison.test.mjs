import assert from "node:assert/strict";
import test from "node:test";
import { getSharedCourseOffering, rankComparisonCourses } from "../lib/course-comparison.ts";

const course = (id, title, titleEn) => ({ id, title, titleEn, credits: 3, level: "大學部" });

test("compares equivalent course names first and leaves out unrelated catalog courses", () => {
  const target = course("1355", "計算機程式設計一", "Introduction to Programming (I)");
  const first = course("306049", "程式設計一", "Programming Language I");
  const second = course("1356", "計算機程式設計二", "Introduction to Programming (II)");
  assert.deepEqual(rankComparisonCourses(target, [target, course("finance", "財政學", "Public Finance"), course("stats", "資料結構", "Data Structures"),
    course("competitive", "競技程式設計一", "Competitive Programming I"), second, first]), [first, second]);
});

test("language courses with similar name patterns stay scoped to the target language", () => {
  const target = course("german", "初級德文語法", "Basic German Grammar");
  const next = course("intermediate", "中級德文語法", "Intermediate German Grammar");
  assert.deepEqual(rankComparisonCourses(target, [course("french", "初級法文語法", "Basic French Grammar"), next]), [next]);
});

test("shows verified shared teaching only for the matching university, sections, and term", () => {
  const undergraduate = { school: "NCCU", code: "703064001", latestOfferingTerm: "115-1" };
  const graduate = { school: "NCCU", code: "791023001", latestOfferingTerm: "115-1" };
  assert.match(getSharedCourseOffering(undergraduate, graduate).sources[graduate.code], /num=791023/);
  assert.equal(getSharedCourseOffering(graduate, undergraduate).assessment, "作業 40%、期中 30%、期末專題 30%");
  assert.equal(getSharedCourseOffering(undergraduate, { ...graduate, latestOfferingTerm: "116-1" }), undefined);
  assert.equal(getSharedCourseOffering(undergraduate, { ...graduate, code: "791999001" }), undefined);
});
