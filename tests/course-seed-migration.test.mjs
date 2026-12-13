import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import test from "node:test";
import { DatabaseSync } from "node:sqlite";

const root = new URL("../", import.meta.url);
const journal = JSON.parse(readFileSync(new URL("drizzle/meta/_journal.json", root), "utf8"));
const seedFiles = journal.entries.filter(({ tag }) => tag.includes("_course_seed_")).map(({ tag }) => new URL(`drizzle/${tag}.sql`, root));

test("課程 seed 有改動時，都已經產生部署用的資料 migration", () => {
  // 執行 scripts/ 的資料更新腳本改了 data/course-seed.json 之後，要再跑 npm run courses:migration。
  execFileSync(process.execPath, ["scripts/build-course-seed-migration.mjs", "--check"], { cwd: root, stdio: "pipe" });
});

test("每個 migration 都列在 journal，每段 SQL 都在 D1 單句 100 KB 以內", () => {
  assert.ok(seedFiles.length > 0);
  for (const { tag } of journal.entries) assert.ok(existsSync(new URL(`drizzle/${tag}.sql`, root)), tag);
  for (const file of seedFiles) {
    for (const statement of readFileSync(file, "utf8").split("--> statement-breakpoint")) {
      assert.ok(Buffer.byteLength(statement) < 100_000);
      assert.ok(!statement.trim().includes("\n"), "一段 SQL 只佔一行，換行字元以 replace() 還原");
    }
  }
});

test("依序套用所有 migration 後，課程資料和 seed 完全一致", () => {
  const db = new DatabaseSync(":memory:");
  for (const { tag } of journal.entries) {
    for (const statement of readFileSync(new URL(`drizzle/${tag}.sql`, root), "utf8").split("--> statement-breakpoint")) {
      if (statement.trim()) db.exec(statement);
    }
  }
  const { records } = JSON.parse(readFileSync(new URL("data/course-seed.json", root), "utf8"));
  const courses = new Map(db.prepare("SELECT * FROM courses").all().map((row) => [row.id, row]));
  const offerings = new Map(db.prepare("SELECT * FROM course_offerings").all().map((row) => [row.id, row]));
  const topics = db.prepare("SELECT course_id, topic FROM course_topics").all().map((row) => `${row.course_id}\u001f${row.topic}`);
  assert.equal(courses.size, records.length);
  assert.equal(offerings.size, records.reduce((total, record) => total + record.offerings.length, 0));
  assert.deepEqual(new Set(topics), new Set(records.flatMap(({ course }) => course.topics.map((topic) => `${course.id}\u001f${topic}`))));
  for (const { course, offerings: courseOfferings } of records) {
    const row = courses.get(course.id);
    assert.deepEqual({ ...row }, {
      id: course.id, school: course.school, code: course.code, title_zh: course.titleZh, title_en: course.titleEn,
      department: course.department, credits: course.credits, level: course.level, topics: JSON.stringify(course.topics),
      description: course.description ?? null, objectives: course.objectives ?? null, prerequisites: course.prerequisites ?? null,
      syllabus_url: course.syllabusUrl ?? null, syllabus_source: course.syllabusSource ?? null,
      offered_terms: JSON.stringify(course.offeredTerms ?? []), requirement: course.requirement ?? null,
    });
    for (const offering of courseOfferings) {
      assert.deepEqual({ ...offerings.get(offering.id) }, {
        id: offering.id, course_id: offering.courseId, semester: offering.semester, section: offering.section,
        teacher: offering.teacher, language: offering.language, schedule: offering.schedule,
        capacity: offering.capacity ?? null, source: offering.source,
      });
    }
  }
});
