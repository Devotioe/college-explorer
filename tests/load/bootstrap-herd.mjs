// Simulates many visitors opening the home page while the D1 catalogue is incomplete (for example
// right after a deploy that changes course-seed.json). Each visitor runs the same loop as
// hooks/use-course-catalog.ts. LOCAL build only: this removes part of the local catalogue (make-incomplete.mjs) and lets the visitors re-import it.
// Usage: node tests/load/bootstrap-herd.mjs [visitors=30] [spreadSeconds=5] [baseUrl]
import { makeIncomplete } from "./make-incomplete.mjs";

const [visitorsArg = "30", spreadArg = "5", base = "http://127.0.0.1:8787"] = process.argv.slice(2);
const post = (cursor) => fetch(`${base}/api/courses/bootstrap`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ cursor }) });
const total = async () => (await (await fetch(`${base}/api/courses?pageSize=1`)).json()).pagination.total;

async function visitor() {
  const t0 = performance.now();
  let posts = 0;
  try {
    let { imported: cursor, done } = await (await fetch(`${base}/api/courses/bootstrap`)).json();
    while (!done) {
      const res = await post(cursor); posts++;
      if (!res.ok) return { ok: false, posts, ms: performance.now() - t0, why: `HTTP ${res.status}` };
      const next = await res.json();
      if (!next.done && next.cursor <= cursor) return { ok: false, posts, ms: performance.now() - t0, why: "no progress" };
      ({ cursor, done } = next);
    }
    return { ok: true, posts, ms: performance.now() - t0 };
  } catch (error) { return { ok: false, posts, ms: performance.now() - t0, why: String(error) }; }
}

makeIncomplete(); // leave the catalogue incomplete, as after a seed change
const samples = [];
let sampling = true;
(async () => { while (sampling) { samples.push(await total()); await new Promise((r) => setTimeout(r, 200)); } })();
const t0 = performance.now();
const runs = await Promise.all(Array.from({ length: Number(visitorsArg) }, (_, i) =>
  new Promise((r) => setTimeout(r, (i / Number(visitorsArg)) * Number(spreadArg) * 1000)).then(visitor)));
sampling = false;
const ms = runs.map((r) => r.ms).sort((a, b) => a - b);
let drops = 0;
for (let i = 1; i < samples.length; i++) if (samples[i] < samples[i - 1] - 100) drops++;
console.log(JSON.stringify({
  visitors: runs.length, settledSeconds: Math.round((performance.now() - t0) / 100) / 10,
  visitorsFailed: runs.filter((r) => !r.ok).length, failReasons: [...new Set(runs.filter((r) => !r.ok).map((r) => r.why))].slice(0, 3),
  bootstrapPosts: runs.reduce((s, r) => s + r.posts, 0), postsIfOneImporter: 33,
  visitorWaitMs: { p50: Math.round(ms[ms.length >> 1]), max: Math.round(ms.at(-1)) },
  catalogueWipesSeen: drops, minTotalSeen: Math.min(...samples), finalTotal: await total(),
}));
