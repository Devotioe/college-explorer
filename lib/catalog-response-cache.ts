import { NextResponse } from "next/server";

// 課程目錄（courses、course_offerings、course_topics）只會由部署時的 drizzle migration 寫入，
// 訪客的請求不會改到它。所以同一個課程查詢在兩次 migration 之間的回應都一樣，可以記在記憶體裡重複使用，
// 省下每次都要查資料庫、組 JSON 的時間（本機只有一個執行緒時，這是撐住尖峰的關鍵）。
//
// 為了確保資料一更新就不再用舊回應，每個請求都會先讀 d1_migrations 的筆數當作版本（很便宜的查詢）；
// 版本一變就清空。讀不到這張表（例如平台用別的方式記錄 migration）時就完全不快取，行為和原本一樣。

type Db = { prepare(query: string): { first<T>(): Promise<T | null> } };

const MAX_CACHED_BYTES = 24 * 1024 * 1024;
const bodies = new Map<string, string>();
let cachedBytes = 0;
let cachedVersion: string | undefined;
let versionUnavailable = false;

async function catalogVersion(db: Db) {
  if (versionUnavailable) return undefined;
  try {
    const row = await db.prepare("SELECT count(*) AS applied, max(id) AS last FROM d1_migrations").first<{ applied: number; last: number | null }>();
    return row ? `${row.applied}:${row.last ?? ""}` : undefined;
  } catch {
    // 這個環境沒有 d1_migrations 表：之後不再多查一次，也不快取。
    versionUnavailable = true;
    return undefined;
  }
}

function remember(key: string, body: string) {
  if (body.length * 2 > MAX_CACHED_BYTES) return;
  bodies.set(key, body);
  cachedBytes += body.length * 2;
  for (const [oldest, value] of bodies) {
    if (cachedBytes <= MAX_CACHED_BYTES || oldest === key) break;
    bodies.delete(oldest);
    cachedBytes -= value.length * 2;
  }
}

function jsonResponse(body: string) {
  return new NextResponse(body, { status: 200, headers: { "content-type": "application/json" } });
}

/** 回傳 compute() 的結果；只有 200 的 JSON 回應會被記住，錯誤回應每次都重新計算。 */
export async function cachedCatalogResponse(db: Db, key: string, compute: () => Promise<Response>) {
  const version = await catalogVersion(db);
  if (version === undefined) return compute();
  if (version !== cachedVersion) {
    bodies.clear();
    cachedBytes = 0;
    cachedVersion = version;
  }
  const hit = bodies.get(key);
  if (hit !== undefined) {
    bodies.delete(key);
    bodies.set(key, hit);
    return jsonResponse(hit);
  }
  const response = await compute();
  if (response.status !== 200) return response;
  const body = await response.text();
  // 計算期間如果剛好有新的 migration，就不要把可能混到舊資料的結果記下來。
  if (cachedVersion === version && (await catalogVersion(db)) === version) remember(key, body);
  return jsonResponse(body);
}
