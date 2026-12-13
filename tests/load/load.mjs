// Minimal load generator (no dependencies). Runs a scenario at a fixed concurrency for a
// fixed duration and prints throughput, latency percentiles and status-code counts as JSON.
//
// Usage: node tests/load/load.mjs <scenario> [concurrency=10] [seconds=10] [baseUrl=http://127.0.0.1:8787]
// Run against a local build only (`npm run start`), never a live deployment.
import { scenarios } from "./scenarios.mjs";

const [name, concArg = "10", secArg = "10", base = "http://127.0.0.1:8787"] = process.argv.slice(2);
const scenario = scenarios[name];
if (!scenario) {
  console.error("Unknown scenario. Known:", Object.keys(scenarios).join(", "));
  process.exit(2);
}
const concurrency = Number(concArg);
const durationMs = Number(secArg) * 1000;
const ctx = scenario.setup ? await scenario.setup(base) : {};

const latencies = [];
const statuses = {};
const errors = {};
const samples = {};
let bytes = 0;
let seq = 0;
const started = performance.now();
const deadline = started + durationMs;

async function worker(id) {
  while (performance.now() < deadline) {
    const n = seq++;
    const { url, init } = scenario.request(base, ctx, n, id);
    const t0 = performance.now();
    try {
      const res = await fetch(url, { ...init, signal: AbortSignal.timeout(60_000) });
      const body = await res.arrayBuffer();
      bytes += body.byteLength;
      if (res.status >= 500 && !samples[res.status]) samples[res.status] = new TextDecoder().decode(body).slice(0, 160);
      statuses[res.status] = (statuses[res.status] ?? 0) + 1;
    } catch (error) {
      const key = error?.cause?.code ?? error?.name ?? "error";
      errors[key] = (errors[key] ?? 0) + 1;
    }
    latencies.push(performance.now() - t0);
  }
}

await Promise.all(Array.from({ length: concurrency }, (_, id) => worker(id)));
const elapsed = (performance.now() - started) / 1000;
latencies.sort((a, b) => a - b);
const pct = (p) => latencies.length ? Math.round(latencies[Math.min(latencies.length - 1, Math.floor(latencies.length * p))]) : null;
const ok = Object.entries(statuses).filter(([code]) => code.startsWith("2")).reduce((sum, [, count]) => sum + count, 0);
console.log(JSON.stringify({
  scenario: name, concurrency, seconds: Math.round(elapsed * 10) / 10, requests: latencies.length,
  rps: Math.round((latencies.length / elapsed) * 10) / 10,
  p50: pct(0.5), p90: pct(0.9), p99: pct(0.99), max: latencies.length ? Math.round(latencies.at(-1)) : null,
  okRate: latencies.length ? Math.round((ok / latencies.length) * 1000) / 10 : 0,
  statuses, errors, samples, avgKB: latencies.length ? Math.round(bytes / latencies.length / 1024) : 0,
}));
