// Leaves the LOCAL D1 catalogue incomplete, the way a deploy with a changed course-seed.json would:
// removes the last 200 NCCU courses (with their offerings and topics) and adds one stale NCCU course
// that is no longer in the seed. Works with both the old and the fixed bootstrap route.
// Usage: node tests/load/make-incomplete.mjs   (after `npm run build`; uses dist/server/wrangler.json)
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const repoRoot = fileURLToPath(new URL("../../", import.meta.url));

const last200 = "SELECT id FROM courses WHERE school = 'NCCU' AND id NOT LIKE 'nccu-stale%' ORDER BY id DESC LIMIT 200";
const sql = [
  `DELETE FROM course_offerings WHERE course_id IN (${last200})`,
  `DELETE FROM course_topics WHERE course_id IN (${last200})`,
  `DELETE FROM courses WHERE id IN (${last200})`,
  "INSERT OR IGNORE INTO courses (id, school, code, title_zh, title_en, department, credits, level, topics) VALUES ('nccu-stale-test', 'NCCU', 'STALE', '已下架課程', 'Stale course', '測試', 2, 'undergraduate', '[\"stale\"]')",
  "INSERT OR IGNORE INTO course_topics (course_id, topic) VALUES ('nccu-stale-test', 'stale')",
  "INSERT OR IGNORE INTO course_offerings (id, course_id, semester, section, teacher, language, schedule, capacity, source) VALUES ('nccu-stale-test-115-1', 'nccu-stale-test', '115-1', '01', 'x', 'zh', '', 0, 'test')",
].join("; ");

export function makeIncomplete() {
  execFileSync(process.execPath, ["--import", "./scripts/sites-env.mjs", "./node_modules/wrangler/bin/wrangler.js", "d1", "execute", "DB", "--local",
    "--config", "dist/server/wrangler.json", "--persist-to", ".wrangler/state", "--command", sql], { cwd: repoRoot, stdio: "ignore" });
}

if (import.meta.url === `file://${process.argv[1]}`) { makeIncomplete(); console.log("local catalogue left incomplete"); }
