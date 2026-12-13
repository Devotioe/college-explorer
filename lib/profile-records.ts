// Pure helpers for the profile page: tabs, account menu entries, avatar initials and the course
// records grouped by semester. No imports, so the node tests can load it directly.

export const PROFILE_TABS = [
  { id: "account", label: "帳號資訊" },
  { id: "transcripts", label: "成績單" },
  { id: "records", label: "我的修課紀錄" },
  { id: "paths", label: "我的學習路徑" },
] as const;
export type ProfileTab = (typeof PROFILE_TABS)[number]["id"];

export const PROFILE_PATH = "/profile";

// The former 我的吉祥物 tab was merged into 我的修課紀錄; old links keep working.
const tabAliases: Record<string, ProfileTab> = { mascot: "records" };

// "#records" (or "records") -> "records"; "#mascot" -> "records"; anything unknown falls back to the account tab.
export function parseProfileHash(hash: string | null | undefined): ProfileTab {
  const id = (hash ?? "").replace(/^#/u, "").trim();
  return PROFILE_TABS.find((tab) => tab.id === id)?.id ?? tabAliases[id] ?? "account";
}

export function profileHref(tab: ProfileTab) {
  return PROFILE_PATH + "#" + tab;
}

// The entries of the avatar menu, in order; each one links to a section of the profile page.
export const ACCOUNT_MENU_ITEMS = [
  { id: "account", label: "我的檔案", href: profileHref("account") },
  { id: "transcripts", label: "上傳成績單", href: profileHref("transcripts") },
  { id: "records", label: "我的修課紀錄", href: profileHref("records") },
  { id: "paths", label: "我的學習路徑", href: profileHref("paths") },
] as const;

// One or two characters for the avatar: the first character of a Chinese name, or the initials of
// the first two words of a Latin name; falls back to the email, then to "?".
export function accountInitials(displayName: string | null | undefined, email?: string | null) {
  for (const source of [displayName, email]) {
    const text = (source ?? "").normalize("NFKC").trim();
    if (!text) continue;
    if (/[\u3400-\u9fff]/u.test(text)) return [...text.replace(/[^\p{L}\p{N}]/gu, "")][0] ?? "?";
    const words = text.split(/[\s._@-]+/u).filter(Boolean);
    return (words.length > 1 ? words[0][0] + words[1][0] : (words[0] ?? "").slice(0, 2)).toUpperCase() || "?";
  }
  return "?";
}

export type RecordRow = { id: string; term: string; courseCode: string; courseName: string; credits: number | null; gradeRaw: string };
export type RecordStatus = "passed" | "failed" | "ungraded";

// passed: numeric >= 60, letter grades A–D, 通過/抵免/免修/及格. failed: below 60, E/F, 不通過/不及格.
// ungraded: withdrawn or still in progress. Credits are only earned when passed.
export function gradeStatus(gradeRaw: string): RecordStatus {
  const grade = gradeRaw.normalize("NFKC").trim().toUpperCase();
  if (!grade || /^(?:退選|停修|W|I|IP|X|未登錄)$/u.test(grade)) return "ungraded";
  if (/^\d{1,3}(?:\.\d+)?$/u.test(grade)) return Number(grade) >= 60 ? "passed" : "failed";
  if (/^(?:[A-D][+-]?|通過|抵免|免修|及格|P|PASS)$/u.test(grade)) return "passed";
  return /^(?:[EF][+-]?|不通過|不及格|NP|FAIL)$/u.test(grade) ? "failed" : "ungraded";
}

export type RecordCourse = RecordRow & { status: RecordStatus };
export type RecordSemester = {
  term: string; label: string; courses: RecordCourse[]; attemptedCredits: number; earnedCredits: number; average: number | null;
};
export type RecordTotals = { courses: number; semesters: number; attemptedCredits: number; earnedCredits: number; average: number | null };

// "114-1" -> "114 學年度上學期"; "114-3" -> summer; unknown formats are kept as they are.
export function termLabel(term: string) {
  const match = /^(\d{2,3})\D+([123])$/u.exec(term.normalize("NFKC").trim());
  if (!match) return term.trim() || "未標示學期";
  return match[1] + " 學年度" + ({ "1": "上學期", "2": "下學期", "3": "暑期" } as const)[match[2] as "1" | "2" | "3"];
}

function weightedAverage(courses: readonly RecordCourse[]) {
  let points = 0;
  let credits = 0;
  for (const { gradeRaw, credits: weight, status } of courses) {
    const score = Number(gradeRaw.normalize("NFKC").trim());
    if (status === "ungraded" || !Number.isFinite(score) || gradeRaw.trim() === "" || !weight) continue;
    points += score * weight;
    credits += weight;
  }
  return credits ? Math.round((points / credits) * 100) / 100 : null;
}

// Semesters oldest first; courses keep their transcript order. The weighted average only counts
// numeric grades with credits.
export function groupRecordsBySemester(rows: readonly RecordRow[]) {
  const byTerm = new Map<string, RecordCourse[]>();
  for (const row of rows) {
    const term = row.term.normalize("NFKC").trim();
    byTerm.set(term, [...(byTerm.get(term) ?? []), { ...row, status: gradeStatus(row.gradeRaw) }]);
  }
  const semesters: RecordSemester[] = [...byTerm]
    .sort(([left], [right]) => (left === "" ? 1 : right === "" ? -1 : left.localeCompare(right, "en", { numeric: true })))
    .map(([term, courses]) => ({
      term, label: termLabel(term), courses,
      attemptedCredits: courses.reduce((sum, { credits, status }) => sum + (status === "ungraded" ? 0 : credits ?? 0), 0),
      earnedCredits: courses.reduce((sum, { credits, status }) => sum + (status === "passed" ? credits ?? 0 : 0), 0),
      average: weightedAverage(courses),
    }));
  const all = semesters.flatMap(({ courses }) => courses);
  const totals: RecordTotals = {
    courses: all.length, semesters: semesters.length,
    attemptedCredits: semesters.reduce((sum, { attemptedCredits }) => sum + attemptedCredits, 0),
    earnedCredits: semesters.reduce((sum, { earnedCredits }) => sum + earnedCredits, 0),
    average: weightedAverage(all),
  };
  return { semesters, totals };
}
