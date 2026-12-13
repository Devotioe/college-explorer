// Applies the drizzle/ migrations that the local D1 database (.wrangler/state) hasn't had yet,
// in the order of drizzle/meta/_journal.json: the tables first, then the course catalogue.
// Run `npm run build` once first so dist/server/wrangler.json exists.
//
//   npm run db:migrate:local [-- --persist-to <dir>]
//
// Applied migrations are recorded in the d1_migrations table (the table Wrangler uses).
// A database set up by hand with the six commands the README used to list (0000–0005) has
// no such record; those six are recorded as applied when their tables already exist.
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { projectRoot } from "./sites-env.mjs";

const args = process.argv.slice(2);
const persistAt = args.indexOf("--persist-to");
const persistTo = persistAt >= 0 ? args[persistAt + 1] : ".wrangler/state";
const config = "dist/server/wrangler.json";
if (!existsSync(`${projectRoot}${config}`)) {
  console.error("dist/server/wrangler.json is missing. Run `npm run build` first.");
  process.exit(1);
}

const wrangler = `${projectRoot}node_modules/wrangler/bin/wrangler.js`;
function d1(...extra) {
  return execFileSync(process.execPath, [wrangler, "d1", "execute", "DB", "--local", "--config", config, "--persist-to", persistTo, ...extra], {
    cwd: projectRoot, encoding: "utf8", stdio: ["ignore", "pipe", "inherit"], maxBuffer: 64 * 1024 * 1024,
  });
}
function query(sql) {
  return JSON.parse(d1("--json", "--command", sql))[0].results;
}

const sqlText = (value) => `'${value.replaceAll("'", "''")}'`;
query("CREATE TABLE IF NOT EXISTS d1_migrations (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT UNIQUE, applied_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP NOT NULL)");
const applied = new Set(query("SELECT name FROM d1_migrations").map((row) => row.name));
const { entries } = JSON.parse(readFileSync(`${projectRoot}drizzle/meta/_journal.json`, "utf8"));

if (!applied.size) {
  const tables = new Set(query("SELECT name FROM sqlite_master WHERE type = 'table'").map((row) => row.name));
  const manual = { "0000": "recommendation_maps", "0001": "courses", "0002": "password_users", "0005": "transcript_analysis_sources" };
  if (tables.has("transcript_analysis_sources")) {
    for (const { tag } of entries.filter(({ tag }) => tag.slice(0, 4) <= "0005")) {
      query(`INSERT INTO d1_migrations (name) VALUES (${sqlText(`${tag}.sql`)})`);
      applied.add(`${tag}.sql`);
    }
    console.log("Existing tables found: recorded 0000–0005 as already applied.");
  } else if (Object.values(manual).some((table) => tables.has(table))) {
    console.error("This local database has only some of the tables from 0000–0005. Apply the rest by hand or delete .wrangler/state and run again.");
    process.exit(1);
  }
}

// All pending migrations go into one file for a single Wrangler run (each run takes a few
// seconds to start). Each migration is followed by its d1_migrations record, so if one fails,
// the ones before it stay recorded and the next run continues from the failed one.
const pending = entries.map(({ tag }) => `${tag}.sql`).filter((name) => !applied.has(name));
if (pending.length) {
  const batch = pending.map((name) => `${readFileSync(`${projectRoot}drizzle/${name}`, "utf8").trim()}\n;\n`
    + `INSERT INTO d1_migrations (name) VALUES (${sqlText(name)});\n`).join("");
  mkdirSync(`${projectRoot}.wrangler/tmp`, { recursive: true });
  const file = `.wrangler/tmp/pending-migrations-${process.pid}.sql`;
  writeFileSync(`${projectRoot}${file}`, batch);
  console.log(`Applying ${pending.length} migrations: ${pending.join(", ")}`);
  try {
    d1("--file", file, "--yes");
  } finally {
    rmSync(`${projectRoot}${file}`, { force: true });
  }
}
const count = pending.length;
const [{ total }] = query("SELECT count(*) AS total FROM courses");
console.log(count ? `Applied ${count} migrations. ${total} courses in the local database.` : `Already up to date. ${total} courses in the local database.`);
