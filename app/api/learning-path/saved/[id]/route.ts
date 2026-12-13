import { and, eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb } from "../../../../../db";
import { aiLearningPaths } from "../../../../../db/schema";
import { cleanPathName, parseSavedResult, readSavedResult } from "../../../../../lib/ai-learning-path-saved";
import { getCurrentPasswordUser } from "../../../../../lib/password-auth";
import { pathMeta } from "../shared";

type Context = { params: Promise<{ id: string }> };
const owned = (userId: string, id: string) => and(eq(aiLearningPaths.id, id), eq(aiLearningPaths.userId, userId));
const notFound = () => NextResponse.json({ error: "找不到這條學習路徑" }, { status: 404 });

export async function GET(_request: Request, { params }: Context) {
  const user = await getCurrentPasswordUser();
  if (!user) return NextResponse.json({ error: "請先登入" }, { status: 401 });
  const { id } = await params;
  const [row] = await getDb().select().from(aiLearningPaths).where(owned(user.id, id)).limit(1);
  if (!row) return notFound();
  const result = readSavedResult(row.result);
  if (!result) return NextResponse.json({ error: "這條學習路徑的內容已毀損，無法開啟。" }, { status: 422 });
  return NextResponse.json({ path: { ...pathMeta(row), result } });
}

// Rename ({ name }), save edits ({ result }), or both.
export async function PATCH(request: Request, { params }: Context) {
  const user = await getCurrentPasswordUser();
  if (!user) return NextResponse.json({ error: "請先登入" }, { status: 401 });
  const { id } = await params;
  const body = await request.json().catch(() => null) as { name?: unknown; result?: unknown } | null;
  if (!body || typeof body !== "object" || (body.name === undefined && body.result === undefined)) {
    return NextResponse.json({ error: "沒有要更新的內容。" }, { status: 400 });
  }
  const changes: Partial<typeof aiLearningPaths.$inferInsert> = { updatedAt: new Date() };
  if (body.name !== undefined) {
    const name = cleanPathName(body.name);
    if (!name) return NextResponse.json({ error: "請輸入名稱，最多 80 字。" }, { status: 400 });
    changes.name = name;
  }
  if (body.result !== undefined) {
    const parsed = parseSavedResult(body.result);
    if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });
    Object.assign(changes, { goal: parsed.data.goal, semesters: parsed.data.semesters, creditCap: parsed.data.creditCap, courseCount: parsed.data.courseCount, result: parsed.data.result });
  }
  const [row] = await getDb().update(aiLearningPaths).set(changes).where(owned(user.id, id)).returning();
  return row ? NextResponse.json({ path: pathMeta(row) }) : notFound();
}

export async function DELETE(_request: Request, { params }: Context) {
  const user = await getCurrentPasswordUser();
  if (!user) return NextResponse.json({ error: "請先登入" }, { status: 401 });
  const { id } = await params;
  const rows = await getDb().delete(aiLearningPaths).where(owned(user.id, id)).returning({ id: aiLearningPaths.id });
  return rows.length ? NextResponse.json({ ok: true }) : notFound();
}
