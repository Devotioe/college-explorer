import { env } from "cloudflare:workers";
import { NextResponse } from "next/server";
import seed from "../../../../data/course-seed.json";

// 課程目錄在部署時由 drizzle/ 的資料 migration 寫入（見 scripts/build-course-seed-migration.mjs），
// 訪客的請求只讀不寫。這裡只回報資料庫裡的課程是否和這次建置附帶的 seed 一致。

type SeedRecord = (typeof seed.records)[number];
const records = seed.records as SeedRecord[];
const nccuRecords = records.filter((record) => record.course.school === "NCCU");
const expectedNccu = nccuRecords.length;

async function importedCount(db: NonNullable<typeof env.DB>) {
  const row = await db.prepare("SELECT count(*) AS total FROM courses").first<{ total: number }>();
  const nccuRow = await db.prepare("SELECT count(*) AS total FROM courses WHERE school = 'NCCU' AND syllabus_url IS NOT NULL AND syllabus_url != ''").first<{ total: number }>();
  const current = Number(row?.total ?? 0);
  return current === records.length && Number(nccuRow?.total ?? 0) === expectedNccu ? current : 0;
}

export async function GET() {
  if (!env.DB) return NextResponse.json({ error: "D1 尚未連線" }, { status: 503 });
  const imported = await importedCount(env.DB);
  return NextResponse.json({ imported, total: records.length, sourceRecords: seed.sourceRecords, done: imported >= records.length });
}
