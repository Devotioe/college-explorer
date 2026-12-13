import { env } from "cloudflare:workers";
import { NextResponse } from "next/server";
import seed from "../../../../data/course-seed.json";

type SeedRecord = (typeof seed.records)[number];
const records = seed.records as SeedRecord[];
const nccuRecords = records.filter((record) => record.course.school === "NCCU");
const expectedNccu = nccuRecords.length;
const nccuCourseIdsJson = JSON.stringify(nccuRecords.map((record) => record.course.id));
const nccuOfferingIdsJson = JSON.stringify(nccuRecords.flatMap((record) => (record.offerings as SeedRecord["offerings"]).map((offering: { id: string }) => offering.id)));

async function importedCount(db: NonNullable<typeof env.DB>) {
  const row = await db.prepare("SELECT count(*) AS total FROM courses").first<{ total: number }>();
  const nccuRow = await db.prepare("SELECT count(*) AS total FROM courses WHERE school = 'NCCU' AND syllabus_url IS NOT NULL AND syllabus_url != ''").first<{ total: number }>();
  const current = Number(row?.total ?? 0);
  return current === records.length && Number(nccuRow?.total ?? 0) === expectedNccu ? current : 0;
}

type CourseRow = { id: string; school: string; code: string; title_zh: string; title_en: string; department: string; credits: number; level: string; topics: string; description: string | null; objectives: string | null; prerequisites: string | null; syllabus_url: string | null; syllabus_source: string | null; offered_terms: string | null; requirement: string | null };
type OfferingRow = { id: string; course_id: string; semester: string; section: string; teacher: string; language: string; schedule: string; capacity: number | null; source: string };

// 只留下資料庫內容和 seed 不一樣的紀錄。內容一樣時 upsert / INSERT OR IGNORE 本來就不會改任何東西，
// 所以跳過它們結果完全相同，但多人同時匯入時不用重複寫入同一批資料。
async function changedRecords(db: NonNullable<typeof env.DB>, chunk: SeedRecord[]) {
  if (chunk.length === 0) return chunk;
  const courseIds = JSON.stringify(chunk.map((record) => record.course.id));
  const offeringIds = JSON.stringify(chunk.flatMap((record) => (record.offerings as SeedRecord["offerings"]).map((offering: { id: string }) => offering.id)));
  const [courseResult, offeringResult, topicResult] = await db.batch([
    db.prepare("SELECT id, school, code, title_zh, title_en, department, credits, level, topics, description, objectives, prerequisites, syllabus_url, syllabus_source, offered_terms, requirement FROM courses WHERE id IN (SELECT value FROM json_each(?))").bind(courseIds),
    db.prepare("SELECT id, course_id, semester, section, teacher, language, schedule, capacity, source FROM course_offerings WHERE id IN (SELECT value FROM json_each(?))").bind(offeringIds),
    db.prepare("SELECT course_id, topic FROM course_topics WHERE course_id IN (SELECT value FROM json_each(?))").bind(courseIds),
  ]);
  const courses = new Map((courseResult.results as CourseRow[]).map((row) => [row.id, row]));
  const offerings = new Map((offeringResult.results as OfferingRow[]).map((row) => [row.id, row]));
  const topics = new Set((topicResult.results as { course_id: string; topic: string }[]).map((row) => `${row.course_id}\u001f${row.topic}`));
  return chunk.filter((record) => {
    const course = record.course;
    const row = courses.get(course.id);
    if (!row) return true;
    const same = row.school === course.school && row.code === course.code && row.title_zh === course.titleZh && row.title_en === course.titleEn
      && row.department === course.department && Number(row.credits) === Number(course.credits) && row.level === course.level
      && row.topics === JSON.stringify(course.topics) && row.description === (course.description ?? null) && row.objectives === (course.objectives ?? null)
      && row.prerequisites === (course.prerequisites ?? null) && row.syllabus_url === (course.syllabusUrl ?? null)
      && row.syllabus_source === (course.syllabusSource ?? null) && row.offered_terms === JSON.stringify(course.offeredTerms ?? [])
      && row.requirement === (course.requirement ?? null);
    if (!same) return true;
    if (course.topics.some((topic: string) => !topics.has(`${course.id}\u001f${topic}`))) return true;
    return (record.offerings as SeedRecord["offerings"]).some((offering: SeedRecord["offerings"][number]) => {
      const existing = offerings.get(offering.id);
      if (!existing) return true;
      // 清華的開課資料一直是 INSERT OR IGNORE（已存在就不更新），所以只要存在就算一樣。
      if (course.school !== "NCCU") return false;
      return existing.course_id !== offering.courseId || existing.semester !== offering.semester || existing.section !== offering.section
        || existing.teacher !== offering.teacher || existing.language !== offering.language || existing.schedule !== offering.schedule
        || (existing.capacity ?? null) !== (offering.capacity ?? null) || existing.source !== offering.source;
    });
  });
}

export async function GET() {
  if (!env.DB) return NextResponse.json({ error: "D1 尚未連線" }, { status: 503 });
  const imported = await importedCount(env.DB);
  return NextResponse.json({ imported, total: records.length, sourceRecords: seed.sourceRecords, done: imported >= records.length });
}

export async function POST(request: Request) {
  if (!env.DB) return NextResponse.json({ error: "D1 尚未連線" }, { status: 503 });
  const body = await request.json().catch(() => ({})) as { cursor?: number };
  const cursor = Math.max(0, Math.floor(Number(body.cursor) || 0));
  // 目錄已完整時，從頭開始的匯入不做任何寫入（例如匿名請求或晚到的訪客）。
  // 已經開始的匯入（cursor > 0）照常跑完，讓 seed 的內容更新和舊資料清理都會完成，跟以前一樣。
  if (cursor === 0 && await importedCount(env.DB) >= records.length) {
    return NextResponse.json({ cursor: records.length, total: records.length, sourceRecords: seed.sourceRecords, done: true });
  }
  const chunk = await changedRecords(env.DB, records.slice(cursor, cursor + 150));
  const statements = [];
  // 匯入改成可重複執行（idempotent）：不先刪除政大課程，避免多人同時匯入時目錄被清空或觸發外鍵錯誤。
  // 已不在 seed 裡的政大舊資料，改在最後一批匯入後一次清掉。
  for (const record of chunk) {
    const course = record.course;
    statements.push(env.DB.prepare("INSERT INTO courses (id, school, code, title_zh, title_en, department, credits, level, topics, description, objectives, prerequisites, syllabus_url, syllabus_source, offered_terms, requirement) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET school=excluded.school, code=excluded.code, title_zh=excluded.title_zh, title_en=excluded.title_en, department=excluded.department, credits=excluded.credits, level=excluded.level, topics=excluded.topics, description=excluded.description, objectives=excluded.objectives, prerequisites=excluded.prerequisites, syllabus_url=excluded.syllabus_url, syllabus_source=excluded.syllabus_source, offered_terms=excluded.offered_terms, requirement=excluded.requirement").bind(course.id, course.school, course.code, course.titleZh, course.titleEn, course.department, course.credits, course.level, JSON.stringify(course.topics), course.description ?? null, course.objectives ?? null, course.prerequisites ?? null, course.syllabusUrl ?? null, course.syllabusSource ?? null, JSON.stringify(course.offeredTerms ?? []), course.requirement ?? null));
    for (const topic of course.topics) {
      statements.push(env.DB.prepare("INSERT OR IGNORE INTO course_topics (course_id, topic) VALUES (?, ?)").bind(course.id, topic));
    }
    // 政大開課資料以前是先刪後插，所以每次匯入都會更新成 seed 的內容；改用 upsert 保持一樣的結果。
    const offeringSql = course.school === "NCCU"
      ? "INSERT INTO course_offerings (id, course_id, semester, section, teacher, language, schedule, capacity, source) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET course_id=excluded.course_id, semester=excluded.semester, section=excluded.section, teacher=excluded.teacher, language=excluded.language, schedule=excluded.schedule, capacity=excluded.capacity, source=excluded.source"
      : "INSERT OR IGNORE INTO course_offerings (id, course_id, semester, section, teacher, language, schedule, capacity, source) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)";
    for (const offering of record.offerings) {
      statements.push(env.DB.prepare(offeringSql).bind(offering.id, offering.courseId, offering.semester, offering.section, offering.teacher, offering.language, offering.schedule, offering.capacity, offering.source));
    }
  }
  for (let index = 0; index < statements.length; index += 75) {
    await env.DB.batch(statements.slice(index, index + 75));
  }
  const nextCursor = Math.min(records.length, cursor + 150);
  if (nextCursor >= records.length) {
    // 只刪除不在 seed 裡的政大資料；seed 裡的資料永遠不會被刪，所以並行匯入也安全。順序配合外鍵：先開課、再主題、最後課程。
    await env.DB.batch([
      env.DB.prepare("DELETE FROM course_offerings WHERE course_id IN (SELECT id FROM courses WHERE school = 'NCCU') AND id NOT IN (SELECT value FROM json_each(?))").bind(nccuOfferingIdsJson),
      env.DB.prepare("DELETE FROM course_topics WHERE course_id IN (SELECT id FROM courses WHERE school = 'NCCU') AND (course_id NOT IN (SELECT value FROM json_each(?)) OR NOT EXISTS (SELECT 1 FROM courses c, json_each(c.topics) t WHERE c.id = course_topics.course_id AND t.value = course_topics.topic))").bind(nccuCourseIdsJson),
      env.DB.prepare("DELETE FROM courses WHERE school = 'NCCU' AND id NOT IN (SELECT value FROM json_each(?))").bind(nccuCourseIdsJson),
    ]);
  }
  return NextResponse.json({ cursor: nextCursor, total: records.length, sourceRecords: seed.sourceRecords, done: nextCursor >= records.length });
}
