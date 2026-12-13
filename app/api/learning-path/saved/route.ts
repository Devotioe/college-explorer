import { desc, eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb } from "../../../../db";
import { aiLearningPaths } from "../../../../db/schema";
import { MAX_SAVED_PATHS, cleanPathName, defaultPathName, parseSavedResult } from "../../../../lib/ai-learning-path-saved";
import { getCurrentPasswordUser } from "../../../../lib/password-auth";
import { pathMeta, pathMetaColumns } from "./shared";

// Saved AI learning paths of the signed-in user. Every query is scoped to the session user.
export async function GET() {
  const user = await getCurrentPasswordUser();
  if (!user) return NextResponse.json({ error: "請先登入" }, { status: 401 });
  const rows = await getDb().select(pathMetaColumns).from(aiLearningPaths).where(eq(aiLearningPaths.userId, user.id)).orderBy(desc(aiLearningPaths.updatedAt));
  return NextResponse.json({ paths: rows.map(pathMeta) });
}

export async function POST(request: Request) {
  const user = await getCurrentPasswordUser();
  if (!user) return NextResponse.json({ error: "請先登入" }, { status: 401 });
  const body = await request.json().catch(() => null) as { name?: unknown; result?: unknown } | null;
  const parsed = parseSavedResult(body?.result);
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });
  const db = getDb();
  const existing = await db.select({ id: aiLearningPaths.id }).from(aiLearningPaths).where(eq(aiLearningPaths.userId, user.id));
  if (existing.length >= MAX_SAVED_PATHS) {
    return NextResponse.json({ error: "最多可以儲存 " + MAX_SAVED_PATHS + " 條學習路徑，請先刪除用不到的。", code: "TOO_MANY_PATHS" }, { status: 409 });
  }
  const now = new Date();
  const row = {
    id: crypto.randomUUID(), userId: user.id, name: cleanPathName(body?.name) || defaultPathName(parsed.data.goal, now),
    goal: parsed.data.goal, semesters: parsed.data.semesters, creditCap: parsed.data.creditCap, courseCount: parsed.data.courseCount,
    result: parsed.data.result, createdAt: now, updatedAt: now,
  };
  await db.insert(aiLearningPaths).values(row);
  return NextResponse.json({ path: pathMeta(row) }, { status: 201 });
}
