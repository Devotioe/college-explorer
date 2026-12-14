const MINUTE = 60;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

const policies = {
  login: { window: 15 * MINUTE, client: 75, account: 15 },
  register: { window: HOUR, client: 12 },
  ai: { window: DAY, client: 160, account: 32, shared: 1500 },
  ocr: { window: DAY, client: 300, account: 85, shared: 1200 },
  transcript: { window: HOUR, client: 75, account: 20 },
  "ocr-titles": { window: HOUR, client: 120, account: 45 },
} as const;

type Policy = keyof typeof policies;
let nextCleanup = 0;

async function privateKey(value: string) {
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(hash), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

/**
 * Reserve all applicable counters in one SQLite statement so concurrent requests cannot
 * exceed a limit or increment the shared counter when an individual limit rejects them.
 */
export async function enforceRateLimit(
  db: D1Database | undefined, request: Request, action: Policy, account?: string, cost = 1, now = Date.now(),
) {
  if (!db) return Response.json({ error: "服務暫時無法使用。" }, { status: 503 });
  const policy = policies[action];
  const seconds = Math.floor(now / 1000);
  const expires = (Math.floor(seconds / policy.window) + 1) * policy.window;
  const prefix = action + ":" + expires + ":";
  // Cloudflare supplies this value. Ignore arbitrary forwarded IP headers.
  const address = request.headers.get("cf-connecting-ip") ?? "unknown";
  const limits = [[prefix + "client:" + await privateKey(address), policy.client]] as [string, number][];
  if (account && "account" in policy) limits.push([prefix + "account:" + await privateKey(account), policy.account]);
  if ("shared" in policy) limits.push([prefix + "shared", policy.shared]);

  try {
    const rows = limits.map(() => "(?, ?)").join(", ");
    const result = await db.prepare(`
      WITH limits (key, maximum) AS (VALUES ${rows}),
        admission AS (
          SELECT NOT EXISTS (
            SELECT 1 FROM limits
            LEFT JOIN request_rate_limits AS counters ON counters.key = limits.key
            WHERE COALESCE(counters.hits, 0) + ? > limits.maximum
          ) AS allowed
        )
      INSERT INTO request_rate_limits (key, hits, expires_at)
        SELECT limits.key, ?, ? FROM limits, admission WHERE admission.allowed = 1
      ON CONFLICT (key) DO UPDATE SET hits = request_rate_limits.hits + excluded.hits
      RETURNING key
    `).bind(...limits.flat(), cost, cost, expires).all();
    if (result.results.length === 0) {
      return Response.json({ error: "操作次數已達上限，請稍後再試。", code: "RATE_LIMITED" }, {
        status: 429, headers: { "Retry-After": String(expires - seconds) },
      });
    }
    if (seconds >= nextCleanup) {
      nextCleanup = seconds + MINUTE;
      await db.prepare(`DELETE FROM request_rate_limits WHERE key IN (
        SELECT key FROM request_rate_limits WHERE expires_at <= ? ORDER BY expires_at LIMIT 1000
      )`).bind(seconds).run().catch(() => {});
    }
    return null;
  } catch (error) {
    // Do not send a paid request or run password hashing when the limit cannot be checked.
    const message = error instanceof Error ? error.message + " " + String((error as { cause?: unknown }).cause ?? "") : String(error);
    console.error("Rate limit check failed", action, message.slice(0, 300));
    if (/no such table/i.test(message)) {
      return Response.json({ error: "資料庫尚未套用最新的 migration（request_rate_limits），請執行 npm run db:migrate:local 後再試。", code: "RATE_LIMIT_TABLE_MISSING" }, { status: 503 });
    }
    return Response.json({ error: "服務暫時無法使用，請稍後再試。", code: "RATE_LIMIT_UNAVAILABLE" }, { status: 503 });
  }
}
