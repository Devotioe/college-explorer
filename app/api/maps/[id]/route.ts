import { and, eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb } from "../../../../db";
import { recommendationMaps } from "../../../../db/schema";
import { getMapOwnerId } from "../owner";

type Context = { params: Promise<{ id: string }> };

export async function PATCH(request: Request, context: Context) {
  const ownerId = await getMapOwnerId();
  if (!ownerId) return NextResponse.json({ error: "需要登入" }, { status: 401 });
  const { id } = await context.params;
  // 格式錯誤的 JSON 當成沒有填名稱，回 400，不再變成 500。
  const body = await request.json().catch(() => null) as { name?: string } | null;
  const name = typeof body?.name === "string" ? body.name.trim().slice(0, 80) : "";
  if (!name) return NextResponse.json({ error: "請輸入地圖名稱" }, { status: 400 });
  const rows = await getDb().update(recommendationMaps).set({ name, updatedAt: new Date() }).where(and(eq(recommendationMaps.id, id), eq(recommendationMaps.userId, ownerId))).returning({ id: recommendationMaps.id });
  return rows.length ? NextResponse.json({ ok: true }) : NextResponse.json({ error: "找不到地圖" }, { status: 404 });
}

export async function DELETE(_request: Request, context: Context) {
  const ownerId = await getMapOwnerId();
  if (!ownerId) return NextResponse.json({ error: "需要登入" }, { status: 401 });
  const { id } = await context.params;
  const rows = await getDb().delete(recommendationMaps).where(and(eq(recommendationMaps.id, id), eq(recommendationMaps.userId, ownerId))).returning({ id: recommendationMaps.id });
  return rows.length ? NextResponse.json({ ok: true }) : NextResponse.json({ error: "找不到地圖" }, { status: 404 });
}
