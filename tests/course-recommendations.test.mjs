import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { indexRecommendationCourses, recommendCourses } from "../lib/course-recommendations.ts";

function course(id, titleZh, properties = {}) {
  return { id, titleZh, code: "703049001", titleEn: "", department: "", topics: [], school: "NCCU", ...properties };
}

test("a natural-language app query retrieves direct and foundational courses with syllabus evidence", () => {
  const index = indexRecommendationCourses([
    course("programming", "程式設計一", { objectives: "參考資料。".repeat(140) + "以 programming 實作命令列專案。" }),
    course("app", "行動應用開發", { description: "設計手機應用介面與實作原型。", syllabusUrl: "https://example.edu/syllabus" }),
    course("other", "電影敘事"),
  ]);
  const results = recommendCourses("我想學做手機 APP", index);
  assert.deepEqual(results.map(({ id }) => id), ["app", "programming"]);
  assert.equal(results[0].syllabusUrl, "https://example.edu/syllabus");
  assert.ok(results[1].evidence.some(({ topic, related }) => topic === "行動應用開發" && related));
  assert.ok(results[1].evidence.some(({ source, excerpt }) => source === "課程目標／大綱" && excerpt.includes("命令列專案")));
});

test("an ASCII alias cannot match an unrelated substring and exact section codes keep their course", () => {
  const index = indexRecommendationCourses([
    course("taiwan", "臺灣歷史", { titleEn: "Taiwan History", code: "999999001" }),
    course("ai", "人工智慧"),
  ]);
  assert.deepEqual(recommendCourses("AI", index).map(({ id }) => id), ["ai"]);
  assert.deepEqual(recommendCourses("703049-011", index, ["ai"]).map(({ id }) => id), ["ai"]);
});

test("common ways to ask about charting data retrieve visualization courses without matching stand-alone words", () => {
  const index = indexRecommendationCourses([
    course("analysis", "資料分析", { titleEn: "Data Analysis" }),
    course("visualization", "資訊視覺化", { description: "介紹資料視覺化與互動圖表。" }),
    course("database", "資料庫系統", { titleEn: "Data Repository Systems" }),
  ]);

  for (const query of ["我想把表格資料變成容易閱讀的圖表", "我想用圖表呈現公司數據", "plot data"]) {
    const results = recommendCourses(query, index);
    assert.deepEqual(results.map(({ id }) => id), ["visualization", "analysis"], query);
    assert.ok(results[0].evidence.some(({ topic, matchedTerm }) => topic === "資料視覺化" && matchedTerm === "資訊視覺化"));
  }
});

test("beginner intent favors topical undergraduate introductions while exact title searches still find advanced courses", () => {
  const index = indexRecommendationCourses([
    course("advanced", "進階機器學習", { level: "大學部" }),
    course("graduate", "機器學習概論", { level: "研究所" }),
    course("intro", "機器學習導論", { level: "大學部" }),
    course("unrelated-intro", "語言學導論", { level: "大學部", description: "討論機器學習如何用於語料研究。" }),
    course("unrelated-english", "學習理論", { titleEn: "Theories of Learning", level: "大學部" }),
  ]);

  for (const query of ["機器學習入門", "零基礎想找機器學習", "beginner machine learning"]) {
    const results = recommendCourses(query, index);
    assert.deepEqual(results.slice(0, 2).map(({ id }) => id), ["intro", "graduate"], query);
    assert.ok(!results.some(({ id }) => id === "unrelated-english"), query);
  }
  assert.equal(recommendCourses("進階機器學習", index)[0].id, "advanced");
});

test("plain language and beginner queries rank relevant courses near the top of the live catalog seed", () => {
  const seed = JSON.parse(readFileSync(new URL("../data/course-seed.json", import.meta.url), "utf8"));
  const catalog = new Map(seed.records.map(({ course }) => [course.id, course]));
  const index = indexRecommendationCourses([...catalog.values()]);
  const topCourses = (query) => recommendCourses(query, index).slice(0, 5).map(({ id }) => catalog.get(id));

  for (const query of ["我想學怎麼讓電腦從範例中自己找規律", "從樣本讓模型學會辨識模式", "learn patterns from data"]) {
    assert.match(topCourses(query)[0].titleZh, /^機器學習(?:概論|導論)?$/u, query);
  }
  assert.match(topCourses("我想把表格資料變成容易閱讀的圖表")[0].titleZh, /(?:資訊|資料|數據)視覺化/u);

  const beginner = topCourses("我想跨校修一門人工智慧入門課");
  assert.equal(beginner[0].level, "大學部");
  assert.match(beginner[0].titleZh, /人工智慧.*(?:導論|概論|入門)/u);
  assert.deepEqual(new Set(beginner.map(({ school }) => school)), new Set(["NCCU", "NTHU"]));
});
