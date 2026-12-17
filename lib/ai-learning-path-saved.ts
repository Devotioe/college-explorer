// Saved AI learning paths: validation and naming. Pure, so the routes and the node tests share it.
// A saved path is the whole AI result plus the student's manual edits (drag layout, swapped alternatives).

export const MAX_SAVED_PATHS = 30;
export const MAX_RESULT_CHARS = 400_000;
export const MAX_NAME_LENGTH = 80;
const MAX_COURSES = 80;

// "我想做 app · 2026-12-13": the goal (shortened) and the date in Taipei time.
export function defaultPathName(goal: string, date: Date) {
  const taipei = new Date(date.getTime() + 8 * 3600_000).toISOString().slice(0, 10);
  const text = goal.normalize("NFKC").replace(/\s+/gu, " ").trim();
  return (text.length > 24 ? text.slice(0, 24) + "…" : text || "學習路徑") + " · " + taipei;
}

export function cleanPathName(value: unknown) {
  return typeof value === "string" ? value.replace(/\s+/gu, " ").trim().slice(0, MAX_NAME_LENGTH) : "";
}

type Json = Record<string, unknown>;
const isRecord = (value: unknown): value is Json => Boolean(value) && typeof value === "object" && !Array.isArray(value);
const isStringList = (value: unknown, max: number): value is string[] =>
  Array.isArray(value) && value.length <= max && value.every((item) => typeof item === "string" && item.length <= 120);

const savedKeys = ["goal", "school", "startTerm", "semesters", "creditCap", "skills", "courses", "comment", "candidateCount", "transcript", "skipped", "answers", "manualLayout", "swaps", "homeSchool", "includeOtherSchool"] as const;

export type SavedPathData = {
  goal: string; semesters: number; creditCap: number; courseCount: number;
  // JSON of the whitelisted result; stored as text.
  result: string;
};

// Checks the result a client wants to save and keeps only the known keys. Returns the columns to store.
export function parseSavedResult(value: unknown): { ok: true; data: SavedPathData } | { ok: false; error: string } {
  const fail = (error: string) => ({ ok: false as const, error });
  if (!isRecord(value)) return fail("學習路徑內容有誤。");
  const goal = typeof value.goal === "string" ? value.goal.normalize("NFKC").trim() : "";
  if (goal.length < 2 || goal.length > 300) return fail("學習路徑缺少學習目標。");
  const { semesters, creditCap } = value;
  if (!Number.isInteger(semesters) || (semesters as number) < 1 || (semesters as number) > 8) return fail("學期數必須是 1 到 8。");
  if (!Number.isInteger(creditCap) || (creditCap as number) < 2 || (creditCap as number) > 25) return fail("學分上限必須是 2 到 25。");
  if (typeof value.startTerm !== "string" || !/^\d{3}-[12]$/u.test(value.startTerm)) return fail("學習路徑缺少起始學期。");
  if (!Array.isArray(value.skills) || value.skills.length > 12 || !value.skills.every(isRecord)) return fail("學習路徑的能力清單有誤。");
  if (!Array.isArray(value.courses) || !value.courses.length || value.courses.length > MAX_COURSES
    || !value.courses.every((course) => isRecord(course) && typeof course.id === "string" && typeof course.title === "string")) return fail("學習路徑的課程清單有誤。");
  const layout = value.manualLayout;
  if (layout !== undefined && layout !== null && !(isRecord(layout) && isRecord(layout.terms) && isStringList(layout.overflow, MAX_COURSES)
    && Object.values(layout.terms).every((ids) => isStringList(ids, MAX_COURSES)))) return fail("手動排序資料有誤。");
  const swaps = value.swaps;
  if (swaps !== undefined && !(Array.isArray(swaps) && swaps.length <= MAX_COURSES && swaps.every((step) => isStringList(step, 2) && step.length === 2))) return fail("替換紀錄有誤。");
  const kept: Json = {};
  for (const key of savedKeys) if (value[key] !== undefined) kept[key] = value[key];
  // School settings: only valid values are kept; paths saved before they existed read as NCCU only.
  if (value.homeSchool !== "NCCU" && value.homeSchool !== "NTHU") delete kept.homeSchool;
  if (typeof value.includeOtherSchool !== "boolean") delete kept.includeOtherSchool;
  kept.goal = goal;
  const result = JSON.stringify(kept);
  if (result.length > MAX_RESULT_CHARS) return fail("學習路徑內容過大。");
  return { ok: true, data: { goal, semesters: semesters as number, creditCap: creditCap as number, courseCount: value.courses.length, result } };
}

export type SavedPathMeta = { id: string; name: string; goal: string; semesters: number; creditCap: number; courseCount: number; createdAt: number; updatedAt: number };

// "2026/12/13 15:04" in Taipei time.
export function formatPathTime(ms: number) {
  const date = new Date(ms + 8 * 3600_000);
  if (Number.isNaN(date.getTime())) return "";
  return date.toISOString().slice(0, 10).replace(/-/gu, "/") + " " + date.toISOString().slice(11, 16);
}

// The text a row's result column holds, parsed back; null when it is not a saved result any more.
export function readSavedResult(text: string): Json | null {
  try {
    const value = JSON.parse(text) as unknown;
    return isRecord(value) ? value : null;
  } catch {
    return null;
  }
}

// What the client compares to know whether the current path differs from the saved one: the parts a
// save would write, in a stable order.
export function savedSnapshot(value: { semesters: number; creditCap: number; courses: unknown; manualLayout?: unknown; swaps?: unknown; goal: string }) {
  return JSON.stringify([value.goal, value.semesters, value.creditCap, value.courses, value.manualLayout ?? null, value.swaps ?? []]);
}
