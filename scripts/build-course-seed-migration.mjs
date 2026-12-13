// Turns data/course-seed.json into D1 migrations under drizzle/, so the course catalogue is
// written when the site is deployed (Sites applies drizzle/ migrations before the new Worker
// goes live) and never by visitors' requests.
//
//   node scripts/build-course-seed-migration.mjs [--check]
//
// The first run writes the whole catalogue and removes any course, offering or topic that is
// not in the seed (for databases filled by the old browser import). Later runs compare the
// seed with drizzle/meta/course-seed-state.json and write only the courses that were added,
// changed or removed. Run it after any script that changes data/course-seed.json, then build
// and deploy. --check exits with an error when the seed has changes without a migration.
import { createHash, randomUUID } from "node:crypto";
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const drizzle = `${root}drizzle/`;
const statePath = `${drizzle}meta/course-seed-state.json`;
const journalPath = `${drizzle}meta/_journal.json`;
const BREAKPOINT = "--> statement-breakpoint";
// D1 rejects single statements over 100 KB; files are kept small for the deploy step too.
const MAX_STATEMENT_BYTES = 90_000;
const MAX_FILE_BYTES = 2_000_000;

const seed = JSON.parse(readFileSync(`${root}data/course-seed.json`, "utf8"));
const hashOf = (record) => createHash("sha256").update(JSON.stringify(record)).digest("hex").slice(0, 16);
const current = Object.fromEntries(seed.records.map((record) => [record.course.id, hashOf(record)]));
let previous = null;
try {
  previous = JSON.parse(readFileSync(statePath, "utf8")).courses;
} catch {
  previous = null;
}

const changed = seed.records.filter((record) => !previous || previous[record.course.id] !== current[record.course.id]);
const removed = previous ? Object.keys(previous).filter((id) => !(id in current)) : [];

if (process.argv.includes("--check")) {
  if (changed.length || removed.length) {
    console.error(`data/course-seed.json has ${changed.length} new or changed and ${removed.length} removed courses without a migration. Run: npm run courses:migration`);
    process.exit(1);
  }
  console.log("Course seed migrations are up to date.");
  process.exit(0);
}
if (!changed.length && !removed.length) {
  console.log("No course changes since the last seed migration.");
  process.exit(0);
}

function literal(value) {
  if (value === null || value === undefined) return "NULL";
  if (typeof value === "number") {
    if (!Number.isFinite(value)) throw new Error(`Not a finite number: ${value}`);
    return String(value);
  }
  const text = String(value);
  if (text.includes("\u0000") || text.includes(BREAKPOINT)) throw new Error(`Unsupported text in seed value: ${text.slice(0, 80)}`);
  if (/[\ue000\ue001]/u.test(text)) throw new Error(`Unsupported private-use character in seed value: ${text.slice(0, 80)}`);
  // Line breaks are written as markers and turned back with replace(), so the files keep one
  // line per statement and a checkout that converts line endings (Git on Windows) can't change
  // the stored text. A marker per break (not || char(10) ||) keeps D1's expression depth limit.
  const quoted = `'${text.replaceAll("'", "''").replaceAll("\r", "\ue000").replaceAll("\n", "\ue001")}'`;
  if (!/[\r\n]/u.test(text)) return quoted;
  return `replace(replace(${quoted}, char(57344), char(13)), char(57345), char(10))`;
}
const list = (values) => values.map(literal).join(", ");

const courseColumns = ["id", "school", "code", "title_zh", "title_en", "department", "credits", "level", "topics", "description",
  "objectives", "prerequisites", "syllabus_url", "syllabus_source", "offered_terms", "requirement"];
const offeringColumns = ["id", "course_id", "semester", "section", "teacher", "language", "schedule", "capacity", "source"];
const upsert = (table, columns, values) => `INSERT INTO ${table} (${columns.join(", ")}) VALUES (${list(values)}) `
  + `ON CONFLICT(id) DO UPDATE SET ${columns.slice(1).map((column) => `${column} = excluded.${column}`).join(", ")};`;

// Same column values the old /api/courses/bootstrap import wrote.
function recordStatements({ course, offerings }) {
  const id = literal(course.id);
  const statements = [upsert("courses", courseColumns, [
    course.id, course.school, course.code, course.titleZh, course.titleEn, course.department, course.credits, course.level,
    JSON.stringify(course.topics), course.description ?? null, course.objectives ?? null, course.prerequisites ?? null,
    course.syllabusUrl ?? null, course.syllabusSource ?? null, JSON.stringify(course.offeredTerms ?? []), course.requirement ?? null,
  ])];
  statements.push(`DELETE FROM course_topics WHERE course_id = ${id};`);
  if (course.topics.length) {
    statements.push(`INSERT OR IGNORE INTO course_topics (course_id, topic) VALUES ${course.topics.map((topic) => `(${id}, ${literal(topic)})`).join(", ")};`);
  }
  statements.push(offerings.length
    ? `DELETE FROM course_offerings WHERE course_id = ${id} AND id NOT IN (${list(offerings.map((offering) => offering.id))});`
    : `DELETE FROM course_offerings WHERE course_id = ${id};`);
  for (const offering of offerings) {
    statements.push(upsert("course_offerings", offeringColumns, [
      offering.id, offering.courseId, offering.semester, offering.section, offering.teacher, offering.language,
      offering.schedule, offering.capacity ?? null, offering.source,
    ]));
  }
  return statements;
}

function removalStatements(ids) {
  const statements = [];
  for (let index = 0; index < ids.length; index += 500) {
    const chunk = list(ids.slice(index, index + 500));
    statements.push(`DELETE FROM course_offerings WHERE course_id IN (${chunk});`,
      `DELETE FROM course_topics WHERE course_id IN (${chunk});`,
      `DELETE FROM courses WHERE id IN (${chunk});`);
  }
  return statements;
}

// First migration only: remove rows that are not in the seed at all, using a helper table
// because the full id lists are too long for one statement.
function cleanupStatements() {
  const statements = ["DROP TABLE IF EXISTS `course_seed_ids`;", "CREATE TABLE `course_seed_ids` (`kind` text NOT NULL, `id` text NOT NULL, PRIMARY KEY(`kind`, `id`));"];
  const ids = [
    ...seed.records.map((record) => ["course", record.course.id]),
    ...seed.records.flatMap((record) => record.offerings.map((offering) => ["offering", offering.id])),
  ];
  for (let index = 0; index < ids.length; index += 1000) {
    statements.push(`INSERT INTO course_seed_ids (kind, id) VALUES ${ids.slice(index, index + 1000).map(([kind, id]) => `(${literal(kind)}, ${literal(id)})`).join(", ")};`);
  }
  statements.push(
    "DELETE FROM course_offerings WHERE id NOT IN (SELECT id FROM course_seed_ids WHERE kind = 'offering');",
    "DELETE FROM course_topics WHERE course_id NOT IN (SELECT id FROM course_seed_ids WHERE kind = 'course');",
    "DELETE FROM courses WHERE id NOT IN (SELECT id FROM course_seed_ids WHERE kind = 'course');",
    "DROP TABLE `course_seed_ids`;",
  );
  return statements;
}

const statements = [...changed.flatMap(recordStatements), ...removalStatements(removed), ...(previous ? [] : cleanupStatements())];
for (const statement of statements) {
  if (Buffer.byteLength(statement) > MAX_STATEMENT_BYTES) throw new Error(`Statement over ${MAX_STATEMENT_BYTES} bytes: ${statement.slice(0, 120)}`);
}
const files = [[]];
let size = 0;
for (const statement of statements) {
  const bytes = Buffer.byteLength(statement) + BREAKPOINT.length + 1;
  if (size + bytes > MAX_FILE_BYTES && files.at(-1).length) {
    files.push([]);
    size = 0;
  }
  files.at(-1).push(statement);
  size += bytes;
}

const journal = JSON.parse(readFileSync(journalPath, "utf8"));
const snapshots = readdirSync(`${drizzle}meta`).filter((name) => /^\d{4}_snapshot\.json$/u.test(name)).sort();
let snapshot = JSON.parse(readFileSync(`${drizzle}meta/${snapshots.at(-1)}`, "utf8"));
const version = createHash("sha256").update(JSON.stringify(current)).digest("hex").slice(0, 8);
const now = Date.now();
files.forEach((fileStatements, part) => {
  const idx = journal.entries.length;
  const tag = `${String(idx).padStart(4, "0")}_course_seed_${version}${files.length > 1 ? `_${part + 1}` : ""}`;
  writeFileSync(`${drizzle}${tag}.sql`, `${fileStatements.join(`${BREAKPOINT}\n`)}\n`);
  // Data-only migration: the schema snapshot is unchanged, as drizzle-kit writes for --custom.
  snapshot = { ...snapshot, id: randomUUID(), prevId: snapshot.id };
  writeFileSync(`${drizzle}meta/${String(idx).padStart(4, "0")}_snapshot.json`, `${JSON.stringify(snapshot, null, 2)}\n`);
  journal.entries.push({ idx, version: "6", when: now + part, tag, breakpoints: true });
  console.log(`drizzle/${tag}.sql: ${fileStatements.length} statements`);
});
writeFileSync(journalPath, JSON.stringify(journal, null, 2));
writeFileSync(statePath, `${JSON.stringify({ generatedAt: seed.generatedAt, courses: current }, null, 1)}\n`);
console.log(`${changed.length} new or changed, ${removed.length} removed courses.`);
