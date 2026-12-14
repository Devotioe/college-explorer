import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { privateApiResponse, protectApiRequest, protectOcrUpload } from "../lib/api-request.ts";
import { enforceRateLimit } from "../lib/request-rate-limit.ts";

const origin = "https://course.example.test";
const path = "/api/transcripts";
const now = Date.UTC(2026, 11, 14, 6);

test("JSON writes keep their body, and the measured byte limit applies without Content-Length", async () => {
  const payload = JSON.stringify({ courseName: "程式設計" });
  const request = new Request(origin + path, { method: "POST", body: payload, headers: { Origin: origin } });
  const checked = await protectApiRequest(request, path);
  assert.ok(checked instanceof Request);
  assert.equal(await checked.text(), payload);

  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    start(controller) {
      controller.enqueue(encoder.encode("x".repeat(1024 * 1024)));
      controller.enqueue(encoder.encode("x"));
      controller.close();
    },
  });
  const oversize = new Request(origin + path, { method: "POST", body: stream, duplex: "half" });
  assert.equal(oversize.headers.has("Content-Length"), false);
  assert.equal((await protectApiRequest(oversize, path)).status, 413);
});

test("writes from another origin are rejected while private responses are not cached", async () => {
  const request = new Request(origin + path, {
    method: "DELETE",
    headers: { Origin: "https://another.example.test", "Sec-Fetch-Site": "same-site" },
  });
  assert.equal((await protectApiRequest(request, path)).status, 403);
  const response = privateApiResponse(Response.json({ id: "local-test" }));
  assert.equal(response.headers.get("Cache-Control"), "private, no-store");
  assert.equal(response.headers.get("X-Content-Type-Options"), "nosniff");
  assert.deepEqual(await response.json(), { id: "local-test" });
});

test("OCR keeps multipart files intact and also enforces a limit on the entire upload", async () => {
  const form = new FormData();
  form.set("file", new Blob(["local fixture"], { type: "image/jpeg" }), "sample.jpg");
  const ocrPath = "/api/ocr/transcript";
  const request = new Request(origin + ocrPath, { method: "POST", body: form });
  assert.equal(await protectApiRequest(request, ocrPath), request);
  const checked = await protectOcrUpload(request);
  assert.equal(await (await checked.formData()).get("file").text(), "local fixture");

  const body = new Uint8Array(12 * 1024 * 1024 + 1);
  assert.equal((await protectOcrUpload(new Request(origin + ocrPath, { method: "POST", body }))).status, 413);
});

test("quota reservations are atomic across counters and reset in the next window", async () => {
  const sqlite = new DatabaseSync(":memory:");
  try {
    const migration = readFileSync(new URL("../drizzle/0018_request_rate_limits.sql", import.meta.url), "utf8");
    sqlite.exec(migration);
    const db = {
      prepare(query) {
        return { bind: (...values) => ({
          all: async () => ({ results: sqlite.prepare(query).all(...values) }),
          run: async () => sqlite.prepare(query).run(...values),
        }) };
      },
    };
    const request = new Request(origin + "/api/learning-path/ai");
    const calls = await Promise.all(Array.from({ length: 18 }, () => enforceRateLimit(db, request, "ai", "account-a", 2, now)));
    assert.equal(calls.filter((res) => res === null).length, 16);
    assert.deepEqual(calls.filter(Boolean).map((res) => res.status), [429, 429]);
    assert.equal(sqlite.prepare("SELECT hits FROM request_rate_limits WHERE key LIKE '%:shared'").get().hits, 32);
    assert.equal(await enforceRateLimit(db, request, "ai", "account-b", 1, now), null);
    assert.equal(await enforceRateLimit(db, request, "ai", "account-a", 2, now + 86_400_000), null);
    assert.equal((await enforceRateLimit(undefined, request, "ai", "account-a", 1, now)).status, 503);
  } finally {
    sqlite.close();
  }
});

test("a missing rate-limit table explains that migrations must be applied", async () => {
  const sqlite = new DatabaseSync(":memory:");
  try {
    const db = {
      prepare(query) {
        return { bind: (...values) => ({
          all: async () => ({ results: sqlite.prepare(query).all(...values) }),
          run: async () => sqlite.prepare(query).run(...values),
        }) };
      },
    };
    const response = await enforceRateLimit(db, new Request(origin + "/api/learning-path/ai"), "ai", "account-a", 1, now);
    assert.equal(response.status, 503);
    const body = await response.json();
    assert.equal(body.code, "RATE_LIMIT_TABLE_MISSING");
    assert.match(body.error, /db:migrate:local/);
  } finally {
    sqlite.close();
  }
});
