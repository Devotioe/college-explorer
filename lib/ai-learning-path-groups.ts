// Deterministic pre-grouping of similar courses for the AI learning path. Course titles decide
// which courses might be substitutes; only then are their goals compared with a cheap text
// similarity. Sequels ((一) vs (二)) are a prerequisite chain, so different levels never group.

export type GroupCourse = {
  id: string; title: string; goals?: string | null; description?: string | null; program?: string | null; topics?: readonly string[] | null;
};
export type ParsedTitle = { base: string; level: number | null; lab: boolean; tier: string };
export type TextStats = { docs: number; df: Map<string, number> };
export type GroupConfig = {
  // Goal similarity (TF-IDF cosine) that is enough on its own, by kind of title match.
  goal: { same: number; alike: number };
  // Goal similarity that still counts as "maybe" and the minimum for an "alike" title when topics agree.
  possible: number;
  // Overlap (Jaccard) of the course topic tags that backs up a title match.
  topics: number;
};
export type PairVerdict = "group" | "possible" | "none";
export type PairResult = { a: string; b: string; titles: "same" | "alike"; score: number | null; verdict: PairVerdict };
export type CourseClusters = { groups: string[][]; possible: string[][]; pairs: PairResult[] };

// Tuned on the NCCU catalog: goals of real substitutes are often in different languages or name
// different programming languages, so their text similarity is low (0.00–0.15). Topic tags
// agree much better, so they back up the title match; high goal similarity needs no backup.
export const DEFAULT_GROUP_CONFIG: GroupConfig = { goal: { same: 0.3, alike: 0.4 }, possible: 0.1, topics: 0.5 };

// Seminar-like titles repeat across departments with unrelated content (研究方法, 專題討論 ...).
const genericTitle = /(?:專題|研討|討論|論文|研究方法|獨立研究|書報|導讀|特論|專論|講座|演講|研究)/u;
const looseTopics = new Set(["其他領域"]);

function topicOverlap(left: readonly string[] | null | undefined, right: readonly string[] | null | undefined) {
  const a = new Set((left ?? []).filter((topic) => !looseTopics.has(topic)));
  const b = new Set((right ?? []).filter((topic) => !looseTopics.has(topic)));
  const union = new Set([...a, ...b]);
  return union.size ? [...a].filter((topic) => b.has(topic)).length / union.size : 0;
}

const levelNumbers = new Map(Object.entries({ 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 上: 1, 下: 2, i: 1, ii: 2, iii: 3, iv: 4 }));
const stripWords = /(?:概論|導論|入門|實習|實務|基礎)/gu;
const tierWords = /(?:初級|初階|中級|中階|高級|高階|進階)/gu;

function levelOf(value: string) {
  return levelNumbers.get(value) ?? (/^\d$/u.test(value) ? Number(value) : null);
}

export function parseCourseTitle(title: string): ParsedTitle {
  let text = title.normalize("NFKC").toLowerCase().replace(/\s+/gu, "");
  let level: number | null = null;
  const bracket = /[(（]([一二三四五上下]|iv|iii|ii|i|\d)[)）]$/u.exec(text);
  if (bracket) {
    level = levelOf(bracket[1]);
    text = text.slice(0, bracket.index);
  }
  const lab = text.includes("實習");
  // "程式設計一" style endings (a CJK digit or a number right after Chinese text).
  const ending = /^(.*[\u3400-\u9fff])([一二三四五]|\d)$/u.exec(text);
  if (level === null && ending) {
    level = levelOf(ending[2]);
    text = ending[1];
  }
  const tier = (text.match(tierWords) ?? []).join("");
  const base = text.replace(stripWords, "").replace(/[\s\p{P}\p{S}]/gu, "");
  return { base, level, lab, tier };
}

function bigrams(value: string) {
  const grams = new Map<string, number>();
  for (let index = 0; index < value.length - 1; index += 1) grams.set(value.slice(index, index + 2), (grams.get(value.slice(index, index + 2)) ?? 0) + 1);
  return grams;
}

function dice(left: string, right: string) {
  const a = bigrams(left);
  const b = bigrams(right);
  let shared = 0;
  for (const [gram, count] of a) shared += Math.min(count, b.get(gram) ?? 0);
  const total = left.length - 1 + (right.length - 1);
  return total > 0 ? 2 * shared / total : 0;
}

// "same": identical base; "alike": one base contains the other with at most three extra characters
// (計算機程式設計 ⊃ 程式設計) or the bigram overlap is high. Different levels of a series,
// different tier words (初級/中級/進階), lab vs lecture and different programs never match.
export function compareTitles(left: GroupCourse, right: GroupCourse): "same" | "alike" | null {
  if (left.program && right.program && left.program !== right.program) return null;
  const a = parseCourseTitle(left.title);
  const b = parseCourseTitle(right.title);
  if (a.base.length < 2 || b.base.length < 2 || a.tier !== b.tier || a.lab !== b.lab) return null;
  // Level 1 and an unnumbered title can be the same intro; any later level only matches itself.
  const first = (level: number | null) => level === null || level === 1;
  if (!(a.level === b.level || (first(a.level) && first(b.level)))) return null;
  if (a.base === b.base) return "same";
  const [short, long] = a.base.length <= b.base.length ? [a.base, b.base] : [b.base, a.base];
  if (short.length >= 3 && long.includes(short) && long.length - short.length <= 3) return "alike";
  return short.length >= 4 && dice(a.base, b.base) >= 0.8 ? "alike" : null;
}

function terms(text: string) {
  const counts = new Map<string, number>();
  const normalized = text.normalize("NFKC").toLowerCase();
  for (const run of normalized.match(/[\u3400-\u9fff]+/gu) ?? []) {
    for (const [gram, count] of bigrams(run)) counts.set(gram, (counts.get(gram) ?? 0) + count);
  }
  for (const word of normalized.match(/[a-z][a-z0-9+#.]{1,}/gu) ?? []) {
    if (word.length > 2) counts.set(word, (counts.get(word) ?? 0) + 1);
  }
  return counts;
}

export function courseGoalText(course: Pick<GroupCourse, "goals" | "description">) {
  const goals = (course.goals ?? "").trim().slice(0, 900);
  return goals.length >= 40 ? goals : (goals + " " + (course.description ?? "")).trim().slice(0, 900);
}

export function buildTextStats(texts: readonly string[]): TextStats {
  const df = new Map<string, number>();
  for (const text of texts) for (const term of terms(text).keys()) df.set(term, (df.get(term) ?? 0) + 1);
  return { docs: texts.length, df };
}

// TF-IDF cosine, so boilerplate such as 本課程 / 學生 / 能夠 weighs almost nothing.
export function textSimilarity(left: string, right: string, stats: TextStats) {
  const weigh = (text: string) => {
    const vector = new Map<string, number>();
    for (const [term, count] of terms(text)) vector.set(term, (1 + Math.log(count)) * Math.log((stats.docs + 1) / ((stats.df.get(term) ?? 0) + 1)));
    return vector;
  };
  const a = weigh(left);
  const b = weigh(right);
  let dot = 0;
  for (const [term, value] of a) dot += value * (b.get(term) ?? 0);
  const norm = (vector: Map<string, number>) => Math.sqrt([...vector.values()].reduce((sum, value) => sum + value * value, 0));
  const scale = norm(a) * norm(b);
  return scale > 0 ? dot / scale : 0;
}

// Finds groups of substitutable courses. Only pairs with similar titles are looked at further: a
// high goal similarity, or topic tags that agree, makes a group; a title match without enough
// evidence is returned as "possible" for the LLM to decide (with the goals shown). Seminar-like
// generic titles are only grouped on a high goal similarity.
export function clusterSimilarCourses(courses: readonly GroupCourse[], stats: TextStats, config: GroupConfig = DEFAULT_GROUP_CONFIG): CourseClusters {
  const pairs: PairResult[] = [];
  const parent = new Map(courses.map(({ id }) => [id, id]));
  const root = (id: string): string => parent.get(id) === id ? id : (parent.set(id, root(parent.get(id)!)), parent.get(id)!);
  const possibleParent = new Map(courses.map(({ id }) => [id, id]));
  const possibleRoot = (id: string): string => possibleParent.get(id) === id ? id : (possibleParent.set(id, possibleRoot(possibleParent.get(id)!)), possibleParent.get(id)!);
  const inPossible = new Set<string>();
  for (let i = 0; i < courses.length; i += 1) {
    for (let j = i + 1; j < courses.length; j += 1) {
      const [a, b] = [courses[i], courses[j]];
      if (a.id === b.id) continue;
      const titles = compareTitles(a, b);
      if (!titles) continue;
      const textA = courseGoalText(a);
      const textB = courseGoalText(b);
      const score = textA && textB ? textSimilarity(textA, textB, stats) : null;
      const generic = genericTitle.test(parseCourseTitle(a.title).base) || genericTitle.test(parseCourseTitle(b.title).base);
      const overlap = topicOverlap(a.topics, b.topics);
      const backed = !generic && overlap >= config.topics && (titles === "same" || (score ?? 0) >= config.possible);
      const verdict: PairVerdict = (score ?? 0) >= config.goal[titles] || backed ? "group"
        : !generic && (score === null || score >= config.possible || titles === "same" || overlap > 0) ? "possible" : "none";
      pairs.push({ a: a.id, b: b.id, titles, score, verdict });
      if (verdict === "group") parent.set(root(a.id), root(b.id));
      else if (verdict === "possible") {
        possibleParent.set(possibleRoot(a.id), possibleRoot(b.id));
        inPossible.add(a.id);
        inPossible.add(b.id);
      }
    }
  }
  const collect = (rootOf: (id: string) => string, only?: ReadonlySet<string>) => {
    const sets = new Map<string, string[]>();
    for (const { id } of courses) if (!only || only.has(id)) sets.set(rootOf(id), [...(sets.get(rootOf(id)) ?? []), id]);
    return [...sets.values()].filter((ids) => ids.length > 1);
  };
  return { groups: collect(root), possible: collect(possibleRoot, inPossible), pairs };
}

export type CandidateSlot = { id: string; alternatives: string[] };
export type BanReason = { id: string; kind: "taken" | "equivalent"; takenIds: string[] };

// The ban list is built before the model runs: a candidate is banned when the student took it, or
// when a taken course is judged equivalent in the high-confidence band (similar title AND agreeing
// goals/topics). Only direct pairs count, so a chain of look-alikes cannot ban an unrelated course.
export function buildBanList(candidateIds: readonly string[], takenIds: ReadonlySet<string>, pairs: readonly Pick<PairResult, "a" | "b" | "verdict">[]) {
  const banned = new Map<string, BanReason>();
  const candidates = new Set(candidateIds);
  for (const id of candidateIds) if (takenIds.has(id)) banned.set(id, { id, kind: "taken", takenIds: [id] });
  for (const { a, b, verdict } of pairs) {
    if (verdict !== "group") continue;
    for (const [candidate, taken] of [[a, b], [b, a]] as const) {
      if (!candidates.has(candidate) || !takenIds.has(taken) || takenIds.has(candidate)) continue;
      const reason = banned.get(candidate) ?? { id: candidate, kind: "equivalent" as const, takenIds: [] };
      if (!reason.takenIds.includes(taken)) reason.takenIds.push(taken);
      banned.set(candidate, reason);
    }
  }
  return banned;
}

// Last line of defence after the model answered: nothing banned may stay in the path or in an
// alternatives list.
export function dropBannedCourses<T extends { courseId: string; alternatives: { courseId: string }[] }>(selection: readonly T[], banned: ReadonlySet<string>): T[] {
  return selection.filter(({ courseId }) => !banned.has(courseId))
    .map((item) => ({ ...item, alternatives: item.alternatives.filter(({ courseId }) => !banned.has(courseId)) }));
}

// Turns clusters into LLM slots. "ordered" lists the candidate ids best first (banned ones already
// removed), so the first member of a group is the representative. "hints" maps a slot to other
// slots whose titles match without enough evidence, for the model to decide.
export function planCandidateSlots(ordered: readonly string[], clusters: Pick<CourseClusters, "groups" | "pairs">) {
  const memberGroup = new Map<string, string[]>();
  for (const group of clusters.groups) for (const id of group) memberGroup.set(id, group);
  const slots: CandidateSlot[] = [];
  const seen = new Set<string>();
  for (const id of ordered) {
    if (seen.has(id)) continue;
    const group = memberGroup.get(id);
    const members = group ? ordered.filter((candidate) => group.includes(candidate)) : [id];
    members.forEach((member) => seen.add(member));
    slots.push({ id: members[0], alternatives: members.slice(1) });
  }
  const slotOf = new Map(slots.flatMap(({ id, alternatives }) => [id, ...alternatives].map((member) => [member, id] as const)));
  const hints = new Map<string, Set<string>>();
  for (const { a, b, verdict } of clusters.pairs) {
    const left = slotOf.get(a);
    const right = slotOf.get(b);
    if (verdict !== "possible" || !left || !right || left === right) continue;
    hints.set(left, (hints.get(left) ?? new Set()).add(right));
    hints.set(right, (hints.get(right) ?? new Set()).add(left));
  }
  return { slots, hints: new Map([...hints].map(([slot, others]) => [slot, [...others]])) };
}

export const PRESET_ALTERNATIVE_NOTE = "課名相近且課程目標相似，內容可以互相替換";

// Adds the deterministic alternatives of each chosen slot, in front of the ones the model listed.
// A course that is a preset alternative of one slot is removed from the model's other lists.
export function mergePresetAlternatives<T extends { courseId: string; alternatives: { courseId: string; note: string }[] }>(
  selection: readonly T[], presets: ReadonlyMap<string, readonly string[]>, limit: number,
): T[] {
  const preset = new Set([...presets.values()].flat());
  const path = new Set(selection.map(({ courseId }) => courseId));
  return selection.map((item) => {
    const own = (presets.get(item.courseId) ?? []).filter((id) => !path.has(id));
    const added = [...own.map((courseId) => ({ courseId, note: PRESET_ALTERNATIVE_NOTE })),
      ...item.alternatives.filter(({ courseId }) => !preset.has(courseId))];
    return { ...item, alternatives: added.slice(0, limit) };
  });
}
