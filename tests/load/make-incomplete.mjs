// Leaves the LOCAL D1 catalogue incomplete, the way a deploy with a changed course-seed.json would:
// removes the last 200 NCCU courses (with their offerings and topics) and adds one stale NCCU course
// that is no longer in the seed. restoreCatalogue() applies the course seed migrations again,
// which is what a deploy does, and brings the catalogue back to the seed.
// Usage: node tests/load/make-incomplete.mjs [--restore]   (after `npm run build`; uses dist/server/wrangler.json)
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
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

function d1(...args) {
  execFileSync(process.execPath, ["--import", "./scripts/sites-env.mjs", "./node_modules/wrangler/bin/wrangler.js", "d1", "execute", "DB", "--local",
    "--config", "dist/server/wrangler.json", "--persist-to", ".wrangler/state", ...args], { cwd: repoRoot, stdio: "ignore" });
}

/** Number of courses in the LOCAL D1, read from the database itself (API responses for the catalogue are cached). */
export function localCourseTotal(school) {
  const out = execFileSync(process.execPath, ["--import", "./scripts/sites-env.mjs", "./node_modules/wrangler/bin/wrangler.js", "d1", "execute", "DB", "--local",
    "--config", "dist/server/wrangler.json", "--persist-to", ".wrangler/state", "--json", "--command", `SELECT count(*) AS total FROM courses${school ? ` WHERE school = '${school.replace(/'/gu, "")}'` : ""}`], { cwd: repoRoot, encoding: "utf8" });
  return JSON.parse(out)[0].results[0].total;
}

export function makeIncomplete() {
  d1("--command", sql);
}

export function restoreCatalogue() {
  const { entries } = JSON.parse(readFileSync(`${repoRoot}drizzle/meta/_journal.json`, "utf8"));
  for (const { tag } of entries.filter(({ tag }) => tag.includes("_course_seed_"))) d1("--file", `drizzle/${tag}.sql`, "--yes");
}

if (import.meta.url === `file://${process.argv[1]}`) {
  if (process.argv.includes("--restore")) {
    restoreCatalogue();
    console.log("local catalogue restored from the course seed migrations");
  } else {
    makeIncomplete();
    console.log("local catalogue left incomplete");
  }
}
