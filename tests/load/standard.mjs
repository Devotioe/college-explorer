// NCCU peak-load standard: open-loop (fixed arrival rate) test per endpoint, plus an
// optional combined run at the full peak mix. See tests/load/README.md for the assumptions.
//
//   node tests/load/standard.mjs [base] [--only a,b] [--duration 20] [--scale 1] [--combined]
//
// Each endpoint is sent requests at its target rate regardless of how fast the server
// answers (real students don't wait for each other), so a slow endpoint shows up as
// rising latency and timeouts, not as politely lower throughput.
import { performance } from "node:perf_hooks";
import { registerUser } from "./scenarios.mjs";

const args = process.argv.slice(2);
const flag = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : fallback;
};
const base = args.find((a) => /^https?:/.test(a)) ?? "http://127.0.0.1:8787";
const only = flag("only")?.split(",");
const duration = Number(flag("duration", 20)) * 1000;
const warmup = Number(flag("warmup", 3)) * 1000;
const scale = Number(flag("scale", 1));
const combined = args.includes("--combined");
const TIMEOUT_MS = 10_000;

// Queries students actually type: course names, subjects, codes, English terms and
// goals in plain words. The front end sends every query to /api/semantic-search first
// and only falls back to the keyword search when that finds nothing.
const QUERIES = [
  "程式設計", "統計學", "微積分", "經濟學", "會計學", "資料結構", "心理學", "法學緒論", "日文", "英文寫作",
  "行銷", "財務管理", "機器學習", "人工智慧", "新聞", "傳播", "政治學", "社會學", "哲學", "歷史",
  "韓文", "民法", "國際關係", "管理學", "投資學", "線性代數", "python", "data science", "marketing", "accounting",
  "我想做 APP", "想學資料科學", "我想當產品經理", "想了解金融科技", "想做遊戲", "程", "程式", "統計", "會計", "經濟",
];
const KEYWORD_QUERIES = ["程式", "統計", "machine learning", "會計", "經濟", "微積分", "資料結構", "心理", "日文", "行銷"];
const SCHOOLS = ["", "", "", "NCCU", "NTHU"];
const LEVELS = ["", "", "大學部", "研究所"];
const LANGUAGES = ["", "", "", "中文", "英文"];
const pick = (list, n) => list[n % list.length];
const json = (body, cookie) => ({
  method: "POST",
  headers: { "content-type": "application/json", ...(cookie ? { cookie } : {}) },
  body: JSON.stringify(body),
});
const withCookie = (cookie) => ({ headers: { cookie } });

// target: requests per second at the assumed NCCU peak. p50/p95 in ms.
export const STANDARD = [
  { name: "page", target: 16, p50: 300, p95: 1000, request: (b) => ({ url: `${b}/` }) },
  { name: "bootstrapGet", target: 16, p50: 300, p95: 1000, request: (b) => ({ url: `${b}/api/courses/bootstrap` }) },
  { name: "me", target: 16, p50: 300, p95: 1000, user: true, request: (b, c) => ({ url: `${b}/api/auth/me`, init: withCookie(c.cookie) }) },
  { name: "transcriptSummary", target: 8, p50: 300, p95: 1000, user: true, request: (b, c) => ({ url: `${b}/api/transcripts?summary=1`, init: withCookie(c.cookie) }) },
  {
    name: "semanticSearch", target: 120, p50: 300, p95: 1000,
    request: (b, _c, n) => ({ url: `${b}/api/semantic-search`, init: json({
      query: pick(QUERIES, n), page: 1 + (n % 7 === 0 ? 1 : 0), pageSize: 24,
      school: pick(SCHOOLS, n >> 1), level: pick(LEVELS, n >> 2), language: pick(LANGUAGES, n >> 3),
    }) }),
  },
  { name: "courseDetail", target: 120, p50: 300, p95: 1000, request: (b, c, n) => ({ url: `${b}/api/courses/${encodeURIComponent(c.courseIds[(n * 7919) % c.courseIds.length])}` }) },
  {
    name: "courseList", target: 80, p50: 300, p95: 1000,
    request: (b, _c, n) => {
      const params = new URLSearchParams({ page: String(1 + (n % 5)), pageSize: "24", school: pick(SCHOOLS, n >> 1), level: pick(LEVELS, n >> 2), language: pick(LANGUAGES, n >> 3) });
      return { url: `${b}/api/courses?${params}` };
    },
  },
  {
    name: "keywordSearch", target: 10, p50: 300, p95: 1000,
    request: (b, _c, n) => ({ url: `${b}/api/courses?${new URLSearchParams({ page: "1", pageSize: "24", q: pick(KEYWORD_QUERIES, n), school: pick(SCHOOLS, n >> 1) })}` }),
  },
  { name: "fullCatalog500", target: 20, p50: 500, p95: 1500, request: (b, _c, n) => ({ url: `${b}/api/courses?page=${(n % 10) + 1}&pageSize=500` }) },
  { name: "login", target: 5, p50: 500, p95: 1500, user: true, request: (b, c) => ({ url: `${b}/api/auth/login`, init: json({ email: c.email, password: "load-test-password" }) }) },
  { name: "register", target: 1, p50: 500, p95: 1500, request: (b, _c, n) => ({ url: `${b}/api/auth/register`, init: json({ email: `std-${Date.now()}-${n}@example.test`, displayName: "S", password: "load-test-password" }) }) },
  { name: "mapsCreate", target: 3, p50: 300, p95: 1000, user: true, request: (b, c, n) => ({ url: `${b}/api/maps`, init: json({ name: `map ${n}`, payload: { courses: c.courseIds.slice(0, 8), n } }, c.cookie) }) },
  { name: "mapsList", target: 3, p50: 300, p95: 1000, user: true, request: (b, c) => ({ url: `${b}/api/maps`, init: withCookie(c.cookie) }) },
  {
    name: "transcriptSave", target: 1, p50: 500, p95: 1500, user: true,
    request: (b, c) => ({ url: `${b}/api/transcripts`, init: json({ fileName: "std.pdf", fileType: "application/pdf", rows: Array.from({ length: 60 }, (_, i) => ({
      term: `${111 + Math.floor(i / 15)}-${(i % 2) + 1}`, courseCode: String(200000 + i), courseName: `課程 ${i}`, credits: 3, gradeRaw: String(70 + (i % 30)), confidence: 0.9,
    })) }, c.cookie) }),
  },
];
export const MAX_ERROR_RATE = 0.005;
export const MIN_THROUGHPUT_RATIO = 0.95;

async function dbStats() {
  try {
    const res = await fetch(`${base}/__dbstats`);
    return res.ok ? await res.json() : null;
  } catch {
    return null;
  }
}

async function courseIds() {
  const ids = [];
  for (let page = 1; ; page += 1) {
    const data = await (await fetch(`${base}/api/courses?page=${page}&pageSize=500`)).json();
    ids.push(...data.courses.map((course) => course.id));
    if (page >= data.pagination.pages) return ids;
  }
}

function percentile(sorted, p) {
  return sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))] : NaN;
}

// Sends `entries` (each with its own rate) open-loop for warmup + duration; records
// only requests started after the warm-up.
async function run(entries, context) {
  const results = new Map(entries.map((e) => [e.name, { latencies: [], errors: 0, timeouts: 0, statuses: {}, sent: 0 }]));
  const inflight = new Set();
  const start = performance.now();
  const measureFrom = start + warmup;
  const end = measureFrom + duration;
  let dbBefore;
  const timers = entries.map((entry) => new Promise((resolve) => {
    const rate = entry.target * scale;
    const gap = 1000 / rate;
    let n = 0;
    const tick = () => {
      const now = performance.now();
      if (now >= end) return resolve();
      // Catch up if the timer fell behind, so the arrival rate stays fixed.
      while (start + n * gap <= now) {
        const sentAt = performance.now();
        const measured = sentAt >= measureFrom;
        const { url, init } = entry.request(base, context, n);
        n += 1;
        const r = results.get(entry.name);
        if (measured) r.sent += 1;
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
        const p = fetch(url, { ...init, signal: controller.signal })
          .then(async (res) => {
            await res.arrayBuffer();
            if (!measured) return;
            r.statuses[res.status] = (r.statuses[res.status] ?? 0) + 1;
            if (res.ok) r.latencies.push(performance.now() - sentAt);
            else r.errors += 1;
          })
          .catch(() => { if (measured) r.timeouts += 1; })
          .finally(() => { clearTimeout(timer); inflight.delete(p); });
        inflight.add(p);
      }
      setTimeout(tick, Math.max(0, start + n * gap - performance.now()));
    };
    tick();
  }));
  setTimeout(async () => { dbBefore = await dbStats(); }, warmup);
  await Promise.all(timers);
  const dbAfterSend = await dbStats();
  await Promise.all(inflight);
  return { results, db: dbBefore && dbAfterSend ? { ms: dbAfterSend.dbMs - dbBefore.dbMs, requests: dbAfterSend.requests - dbBefore.requests } : null };
}

function verdict(entry, r) {
  const ok = r.latencies.sort((a, b) => a - b);
  const seconds = duration / 1000;
  const achieved = ok.length / seconds;
  const failRate = r.sent ? (r.errors + r.timeouts) / r.sent : 1;
  const p50 = percentile(ok, 0.5);
  const p95 = percentile(ok, 0.95);
  const target = entry.target * scale;
  const pass = achieved >= target * MIN_THROUGHPUT_RATIO && failRate <= MAX_ERROR_RATE && p50 <= entry.p50 && p95 <= entry.p95;
  return { name: entry.name, target, achieved: +achieved.toFixed(1), p50: Math.round(p50), p95: Math.round(p95), failRate: +(failRate * 100).toFixed(2), statuses: r.statuses, pass };
}

const context = { courseIds: await courseIds() };
const selected = STANDARD.filter((e) => !only || only.includes(e.name));
if (selected.some((e) => e.user)) Object.assign(context, await registerUser(base, "standard"));

const report = [];
if (combined) {
  const { results, db } = await run(selected, context);
  for (const entry of selected) report.push(verdict(entry, results.get(entry.name)));
  if (db) console.error(`DB busy ${(db.ms / (duration / 1000)).toFixed(0)} ms per second (of 1000)`);
} else {
  for (const entry of selected) {
    const { results, db } = await run([entry], context);
    const v = verdict(entry, results.get(entry.name));
    if (db && db.requests) v.dbMsPerRequest = +(db.ms / db.requests).toFixed(2);
    report.push(v);
    console.error(`${v.pass ? "PASS" : "FAIL"} ${v.name}: ${v.achieved}/${v.target} rps, p50 ${v.p50} ms, p95 ${v.p95} ms, failed ${v.failRate}%${v.dbMsPerRequest != null ? `, DB ${v.dbMsPerRequest} ms/req` : ""} ${JSON.stringify(v.statuses)}`);
    await new Promise((r) => setTimeout(r, 2000));
  }
}
console.log(JSON.stringify({ base, scale, duration: duration / 1000, combined, report }, null, 2));
