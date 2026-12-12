import type { PathSkill } from "./ai-learning-path";

// The optional questionnaire: single-choice answers plus one short note. Every question is
// skippable. The server and the form share these definitions.
export type QuestionOption = { value: string; label: string };
export type Question = { id: "experience" | "math" | "style" | "workload"; label: string; options: readonly QuestionOption[] };
export type Questionnaire = { experience?: string; math?: string; style?: string; workload?: string; note?: string };

export const QUESTIONNAIRE: readonly Question[] = [
  { id: "experience", label: "你對這個目標相關領域（例如程式、設計）的經驗", options: [
    { value: "none", label: "完全沒接觸過" }, { value: "basic", label: "上過入門課或自學過一點" },
    { value: "some", label: "做過小作品或專案" }, { value: "advanced", label: "能獨立完成作品" },
  ] },
  { id: "math", label: "數學／統計基礎", options: [
    { value: "weak", label: "不太熟" }, { value: "ok", label: "還可以" }, { value: "strong", label: "很熟" },
  ] },
  { id: "style", label: "你比較喜歡的課程風格", options: [
    { value: "theory", label: "偏理論與觀念" }, { value: "balanced", label: "都可以" }, { value: "practice", label: "偏實作與專案" },
  ] },
  { id: "workload", label: "每學期的課業負擔", options: [
    { value: "light", label: "輕鬆一點（少修幾門）" }, { value: "normal", label: "正常" }, { value: "heavy", label: "可以很硬（多修一些）" },
  ] },
];
const NOTE_MAX = 80;

export function normalizeQuestionnaire(value: unknown): Questionnaire {
  const source = value && typeof value === "object" ? value as Record<string, unknown> : {};
  const result: Questionnaire = {};
  for (const question of QUESTIONNAIRE) {
    const answer = source[question.id];
    if (typeof answer === "string" && question.options.some((option) => option.value === answer)) result[question.id] = answer;
  }
  const note = typeof source.note === "string" ? source.note.normalize("NFKC").replace(/\s+/gu, " ").trim().slice(0, NOTE_MAX) : "";
  if (note) result.note = note;
  return result;
}

export function hasAnswers(questionnaire: Questionnaire) {
  return Object.keys(questionnaire).length > 0;
}

export function sameQuestionnaire(left: Questionnaire | undefined, right: Questionnaire | undefined) {
  const a = normalizeQuestionnaire(left);
  const b = normalizeQuestionnaire(right);
  return [...QUESTIONNAIRE.map(({ id }) => id), "note" as const].every((key) => (a[key] ?? "") === (b[key] ?? ""));
}

// "label：answer" lines for the prompt (only the questions that were answered).
export function describeQuestionnaire(questionnaire: Questionnaire) {
  const lines = QUESTIONNAIRE.flatMap((question) => {
    const option = question.options.find(({ value }) => value === questionnaire[question.id]);
    return option ? [question.label + "：" + option.label] : [];
  });
  if (questionnaire.note) lines.push("補充：" + questionnaire.note);
  return lines;
}

export type TakenRow = { name: string; grade: string };

// Completed courses as one compact line, "課名（成績）、…". The same course is listed once.
export function formatTakenBackground(rows: readonly TakenRow[], limit = 90) {
  const seen = new Set<string>();
  const items: string[] = [];
  for (const { name, grade } of rows) {
    const title = name.normalize("NFKC").trim();
    if (!title || seen.has(title)) continue;
    seen.add(title);
    const score = grade.normalize("NFKC").trim();
    items.push(score && score.length <= 4 ? title + "（" + score + "）" : title);
    if (items.length === limit) break;
  }
  return items.join("、");
}

export function describeBackground(taken: string, questionnaire: Questionnaire) {
  const parts: string[] = [];
  if (taken) parts.push("已修課程（成績）：" + taken);
  const answers = describeQuestionnaire(questionnaire);
  if (answers.length) parts.push("學生自己填的問卷（只在沒有修課紀錄可佐證時採用）：\n" + answers.join("\n"));
  return parts.length ? "學生背景：\n" + parts.join("\n") : "";
}

// Titles that look like a first course of a subject. Used only for skills the student already has
// a base in, so a goal like "I know programming" does not start at 程式設計概論 again.
const foundationTitle = /概論|導論|入門|基礎|初級|初階|introduction|intro\b|（[一1Ii]）|\([一1Ii]\)|[^\d\s（(]一$/iu;
export function isFoundationTitle(title: string) {
  return foundationTitle.test(title.normalize("NFKC").trim());
}

// Drops foundation courses that only matched skills the student already has a base in. Keeps the
// list untouched when that would leave too few candidates.
export function skipFoundationCandidates<T extends { course: { titleZh: string }; skills: readonly string[] }>(
  candidates: readonly T[], skills: readonly PathSkill[], minKeep = 8,
): T[] {
  const level = new Map(skills.map((skill) => [skill.name, skill.level ?? "入門"]));
  const kept = candidates.filter(({ course, skills: matched }) => !(
    isFoundationTitle(course.titleZh) && matched.length > 0 && matched.every((name) => (level.get(name) ?? "入門") !== "入門")
  ));
  return kept.length >= minKeep ? kept : [...candidates];
}
