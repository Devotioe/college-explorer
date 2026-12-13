import type { PathSkill } from "./ai-learning-path";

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

export function describeBackground(taken: string) {
  return taken ? "學生背景：\n已修課程（成績）：" + taken : "";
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
