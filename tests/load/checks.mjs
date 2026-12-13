// Behaviour checks under concurrency and with hostile input, against a LOCAL build only.
// Usage: node tests/load/checks.mjs [baseUrl=http://127.0.0.1:8787] Some checks change the local D1 (make-incomplete.mjs removes part of
// the catalogue); the script re-imports the catalogue at the end.
import { registerUser } from "./scenarios.mjs";
import { makeIncomplete } from "./make-incomplete.mjs";

const base = process.argv[2] ?? "http://127.0.0.1:8787";
const results = [];
const record = (name, pass, detail) => { results.push({ name, pass, detail }); };
const post = (path, body, headers = {}) => fetch(base + path, {
  method: "POST", headers: { "content-type": "application/json", ...headers }, body: typeof body === "string" ? body : JSON.stringify(body),
});
const timed = async (fn) => { const t = performance.now(); const r = await fn(); return [r, Math.round(performance.now() - t)]; };

async function bootstrapAll() {
  let cursor = 0;
  for (;;) {
    const data = await (await post("/api/courses/bootstrap", { cursor })).json();
    if (data.done) return;
    cursor = data.cursor;
  }
}
async function courseTotal() {
  return (await (await fetch(base + "/api/courses?pageSize=1")).json()).pagination.total;
}

// 1. An anonymous bootstrap call must not be able to shrink the catalogue.
{
  const before = await courseTotal();
  const res = await post("/api/courses/bootstrap", { cursor: 999999 });
  await post("/api/courses/bootstrap", { cursor: 0 });
  const afterAnon = await courseTotal();
  record("anonymous bootstrap calls leave the full catalogue untouched", before === 4804 && afterAnon === before,
    `anonymous POST status ${res.status}; courses before ${before}, after anonymous cursor=999999 and cursor=0 calls ${afterAnon}`);
  // Three clients importing at the same time while the catalogue is incomplete.
  makeIncomplete();
  const incomplete = await courseTotal();
  await Promise.all([bootstrapAll(), bootstrapAll(), bootstrapAll()]);
  const afterRace = await courseTotal();
  const status = await (await fetch(base + "/api/courses/bootstrap")).json();
  record("3 concurrent bootstraps end with full catalogue", afterRace === 4804 && status.done,
    `total ${incomplete} before, ${afterRace} after; bootstrap status ${JSON.stringify(status)}`);
}

// 2. AI learning path reaches the OpenAI key check without a login.
{
  const res = await post("/api/learning-path/ai", { goal: "我想做 APP" });
  const body = await res.json();
  record("AI learning path requires login before spending OpenAI credit", res.status === 401,
    `anonymous request got ${res.status} ${body.code ?? ""} (503 = it would call OpenAI if a key were set)`);
}

// 3. Login timing: unknown email vs wrong password.
{
  const { email } = await registerUser(base, "timing");
  const known = [], unknown = [];
  for (let i = 0; i < 15; i++) {
    known.push((await timed(() => post("/api/auth/login", { email, password: "wrong-password-1" })))[1]);
    unknown.push((await timed(() => post("/api/auth/login", { email: `nobody${i}@example.test`, password: "wrong-password-1" })))[1]);
  }
  const med = (a) => a.sort((x, y) => x - y)[a.length >> 1];
  record("login timing does not reveal whether an email is registered", Math.abs(med(known) - med(unknown)) < 30,
    `median ms: registered email ${med(known)}, unregistered ${med(unknown)}`);
}

// 4. Brute force: no rate limit on login.
{
  const { email } = await registerUser(base, "brute");
  const codes = {};
  await Promise.all(Array.from({ length: 60 }, async (_, i) => {
    const r = await post("/api/auth/login", { email, password: `guess-${i}-xxxx` });
    codes[r.status] = (codes[r.status] ?? 0) + 1;
  }));
  record("login is rate limited after repeated failures", !!codes[429], `60 wrong passwords in parallel: ${JSON.stringify(codes)}`);
}

// 5. Concurrent registration with the same email.
{
  const email = `dup-${Date.now()}@example.test`;
  const codes = {};
  await Promise.all(Array.from({ length: 20 }, async () => {
    const r = await post("/api/auth/register", { email, displayName: "Dup", password: "load-test-password" });
    codes[r.status] = (codes[r.status] ?? 0) + 1;
  }));
  record("20 parallel registrations with one email create exactly one account", codes[201] === 1 && codes[409] === 19, JSON.stringify(codes));
}

// 6. Cross-user access to maps and transcripts.
{
  const a = await registerUser(base, "owner");
  const b = await registerUser(base, "other");
  const map = (await (await post("/api/maps", { name: "A's map", payload: { x: 1 } }, { cookie: a.cookie })).json()).map;
  const patch = await fetch(`${base}/api/maps/${map.id}`, { method: "PATCH", headers: { "content-type": "application/json", cookie: b.cookie }, body: JSON.stringify({ name: "hijacked" }) });
  const del = await fetch(`${base}/api/maps/${map.id}`, { method: "DELETE", headers: { cookie: b.cookie } });
  const stillThere = (await (await fetch(`${base}/api/maps`, { headers: { cookie: a.cookie } })).json()).maps.find((m) => m.id === map.id);
  record("another user cannot rename or delete my map", stillThere?.name === "A's map",
    `PATCH ${patch.status}, DELETE ${del.status}, map name now ${stillThere?.name ?? "(gone)"}`);
  const t = await (await post("/api/transcripts", { fileName: "a.pdf", rows: [{ term: "112-1", courseName: "微積分", gradeRaw: "90", credits: 3 }] }, { cookie: a.cookie })).json();
  const read = await fetch(`${base}/api/transcripts/${t.transcript.id}`, { headers: { cookie: b.cookie } });
  const page = await fetch(`${base}/transcripts/${t.transcript.id}`, { headers: { cookie: b.cookie } });
  const pageText = await page.text();
  record("another user cannot read my transcript", read.status === 404 || read.status === 403,
    `API ${read.status}; result page ${page.status}${pageText.includes("微積分") ? " and shows the course" : ""}`);

  // Legacy identity headers: trusted as-is if the Worker is reachable without the hosting proxy.
  const spoof = { "oai-authenticated-user-id": "victim-user", "oai-authenticated-user-email": "victim@example.test" };
  const created = await post("/api/maps", { name: "victim map", payload: {} }, spoof);
  const listed = await fetch(`${base}/api/maps`, { headers: spoof });
  record("forged oai-authenticated-* headers are not trusted", created.status === 401,
    `create with forged headers ${created.status}, list ${listed.status} (${(await listed.json()).maps?.length ?? 0} maps)`);

  // Logout invalidates the session server-side.
  await fetch(`${base}/api/auth/logout`, { method: "POST", headers: { cookie: a.cookie } });
  const me = await fetch(`${base}/api/auth/me`, { headers: { cookie: a.cookie } });
  const meBody = await me.json();
  record("old session cookie stops working after logout", !meBody.user, `me after logout: ${me.status} ${JSON.stringify(meBody).slice(0, 80)}`);
}

// 7. Input limits.
{
  const { cookie } = await registerUser(base, "limits");
  const checks = [
    ["semantic query over 200 chars rejected", () => post("/api/semantic-search", { query: "a".repeat(201) }), 400],
    ["semantic malformed JSON rejected", () => post("/api/semantic-search", "{not json"), 400],
    ["map payload over 100 KB rejected", () => post("/api/maps", { name: "big", payload: { s: "x".repeat(120_000) } }, { cookie }), 413],
    ["map with malformed JSON returns 4xx", () => post("/api/maps", "{bad", { cookie }), 400],
    ["transcript with 301 rows rejected", () => post("/api/transcripts", { rows: Array.from({ length: 301 }, () => ({ courseName: "x", gradeRaw: "1" })) }, { cookie }), 400],
    ["courses pageSize=100000 is capped", () => fetch(`${base}/api/courses?pageSize=100000`), 200],
    ["courses page=-5 handled", () => fetch(`${base}/api/courses?page=-5`), 200],
    ["courses with SQL-ish query handled", () => fetch(`${base}/api/courses?q=${encodeURIComponent("%' OR 1=1 --")}`), 200],
    ["register with 10 KB password rejected", () => post("/api/auth/register", { email: `long${Date.now()}@example.test`, displayName: "L", password: "p".repeat(10_000) }), 400],
    ["login with 1 MB password handled quickly", () => post("/api/auth/login", { email: "nobody@example.test", password: "p".repeat(1_000_000) }), 401],
  ];
  for (const [name, fn, expected] of checks) {
    const [res, ms] = await timed(fn);
    const text = await res.text();
    let extra = "";
    if (name.includes("pageSize")) extra = `, returned ${JSON.parse(text).courses.length} rows`;
    if (name.includes("SQL")) extra = `, total ${JSON.parse(text).pagination.total}`;
    record(name, res.status === expected, `${res.status} in ${ms} ms${extra}`);
  }
  // Large body: does the server read an arbitrarily large JSON body?
  const big = JSON.stringify({ query: "程式", pad: "x".repeat(50 * 1024 * 1024) });
  const [res, ms] = await timed(() => post("/api/semantic-search", big));
  record("50 MB request body is refused early", res.status === 413, `${res.status} after ${ms} ms`);
}

// Restore the catalogue in case anything above left it partial.
await bootstrapAll();
record("catalogue restored", (await courseTotal()) === 4804, `total ${await courseTotal()}`);

for (const { name, pass, detail } of results) console.log(`${pass ? "PASS" : "FAIL"}  ${name} — ${detail}`);
