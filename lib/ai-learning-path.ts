// AI learning path: the LLM only turns a goal into skills and picks courses from a
// retrieved candidate list. Everything here is deterministic so it can be unit-tested
// and rerun on the client when the user changes the number of semesters.

export type PathTermKind = "fall" | "spring" | "either" | "unknown";
export const SKILL_LEVELS = ["入門", "有基礎", "進階"] as const;
export type SkillLevel = (typeof SKILL_LEVELS)[number];
// level: where the student stands in this skill now; levelBasis: the one-line evidence for it.
// confident: the level is backed by clear transcript evidence, so a questionnaire answer cannot change it.
export type PathSkill = { name: string; keywords: string[]; priority: number; level?: SkillLevel; levelBasis?: string; confident?: boolean };
// A goal-specific question the model asks about one skill; every option maps to a level.
export type SkillOption = { label: string; level: SkillLevel };
export type SkillQuestion = { id: string; skill: string; question: string; options: SkillOption[] };
export type SkillAnswers = Record<string, number>;
export type PathAlternativeChoice = { courseId: string; note: string };
export type PathSelection = {
  courseId: string; skill: string; reason: string; orderReason: string; dependsOn: string[]; priority: number;
  alternatives: PathAlternativeChoice[];
};
// A course that can take the place of a path course (similar content). It carries what the
// card needs and what a swap needs to turn it into a path course.
export type PathAlternative = {
  id: string; code: string; title: string; credits: number; department: string; level?: string;
  term: PathTermKind; note: string; notes: string[]; dependsOn: string[];
};
export type PathCourse = {
  id: string; code: string; title: string; credits: number; department: string; level?: string;
  skill: string; reason: string; orderReason?: string; priority: number; dependsOn: string[]; term: PathTermKind; notes: string[];
  alternatives?: PathAlternative[];
};
export type PathTerm = { term: string; label: string };
export type PathOverflowReason = "semesters" | "credits" | "term" | "prerequisite";
export type PathPlan = {
  terms: (PathTerm & { courses: PathCourse[]; credits: number })[];
  overflow: (PathCourse & { overflowReason: PathOverflowReason; explanation: string })[];
  creditCap: number;
  notes: string[];
};

export const DEFAULT_CREDIT_CAP = 9;
export const MAX_SKILLS = 6;
export const MAX_KEYWORDS = 8;
export const MAX_ALTERNATIVES = 5;

const schemaObject = (properties: Record<string, unknown>) => ({
  type: "object", additionalProperties: false, properties, required: Object.keys(properties),
});

export const skillPlanSchema = schemaObject({
  skills: { type: "array", items: schemaObject({
    name: { type: "string" },
    keywords: { type: "array", items: { type: "string" } },
    priority: { type: "integer", enum: [1, 2, 3] },
    current_level: { type: "string", enum: [...SKILL_LEVELS] },
    level_basis: { type: "string" },
    level_confident: { type: "boolean" },
  }) },
  questions: { type: "array", items: schemaObject({
    skill: { type: "string" },
    question: { type: "string" },
    options: { type: "array", items: schemaObject({ label: { type: "string" }, level: { type: "string", enum: [...SKILL_LEVELS] } }) },
  }) },
});

export const courseSelectionSchema = schemaObject({
  courses: { type: "array", items: schemaObject({
    course_id: { type: "string" },
    skill: { type: "string" },
    reason: { type: "string" },
    order_reason: { type: "string" },
    depends_on: { type: "array", items: { type: "string" } },
    alternatives: { type: "array", items: schemaObject({ course_id: { type: "string" }, note: { type: "string" } }) },
    priority: { type: "integer", enum: [1, 2, 3] },
  }) },
});

export const skillPlanInstructions = [
  "你是大學選課顧問。把學生的學習目標拆成 2 到 6 項需要具備的能力。",
  "每項能力提供 3 到 8 個用來搜尋課程的關鍵字，同時包含繁體中文和英文，例如課名常見用詞（程式設計、資料結構、資料庫、人機互動）與英文術語。",
  "能力 name 一律只用繁體中文，不要附英文或括號註解（英文術語只放在 keywords）。關鍵字要是課程名稱或課綱可能出現的詞，不要寫完整句子。priority 1 代表核心必備，2 代表重要，3 代表加分延伸。",
  "輸入可能附上「學生背景」：已修課程（課名與成績）。請據此為每項能力判斷學生目前的程度 current_level：入門（幾乎沒接觸過）、有基礎（修過或做過入門到中階內容）、進階（已有深入或實作經驗）。成績偏低（例如 70 分以下）的相關課只能算勉強有基礎。沒有任何背景資料時一律填「入門」。",
  "level_basis 用繁體中文一句話寫判斷依據，盡量點出具體的已修課名與成績，例如「修過程式設計與計算機程式設計（一），成績 85 以上」；沒有資料時寫「沒有已修課程資料，先從入門開始」。",
  "level_confident：只有已修課程明確足以判斷這項能力的程度時才填 true（例如有直接相關的課和成績，或明確沒有任何相關課但這項能力顯然需要從頭學）。只能靠猜的就填 false。沒有已修課程資料時，每項能力都填 false。",
  "questions：針對 level_confident 為 false 的能力，各問最多一題，幫你判斷學生真正的程度；全部能力都有把握時 questions 留空陣列。最多 5 題，挑最影響選課的能力優先。每題 skill 必須與能力 name 完全相同；question 用繁體中文一句話，要貼近學生的目標與能力（例如目標是做 app，就問做過什麼樣的 app，不要問泛泛的「你程度如何」）；options 給 3 到 4 個互斥的單選答案，label 用繁體中文、具體描述做過或會的事（20 字內），level 對應該答案代表的程度，並涵蓋由淺到深，第一個選項應是「完全沒接觸過」這一類。",
  "關鍵字要對應學生目前程度的下一步：有基礎或進階的能力，關鍵字不要放入門、概論、基礎類的課名，改放中階以上的課名（例如已會程式設計就找資料結構、物件導向、軟體工程）。程度不確定的能力，關鍵字從入門到中階都放一些。",
  "依指定 JSON schema 回傳。",
].join("\n");

export const courseSelectionInstructions = [
  "你是大學選課顧問。根據學生的學習目標、能力清單與候選課程，挑出能組成學習路徑的課程。",
  "只能從候選課程的 id 中挑選，不可自行新增課程。挑 6 到 12 門，以能直接幫助達成目標的課為主，關聯薄弱的課不要選。",
  "請主動找出候選課程中功能相近、內容高度重疊而可以互相替代的課，視為同一組：每組只把最適合的一門放進 courses，其他組員放進這門課的 alternatives。例如「程式設計」「計算機程式設計（一）」「程式設計概論」「基礎程式設計」是同一組；同名但不同系開的課、同一能力的入門課通常也是同一組。候選課程很多時，通常會有好幾組。",
  "alternatives 每一項填候選課程的 course_id，以及 note：用繁體中文一句話說明這門課和主要課的差異或為什麼可以替換。alternatives 只能放候選課程的 id，不可放已經在 courses 裡的課，同一門課也不能出現在兩門課的 alternatives。沒有可替換的課就留空陣列。",
  "候選課程中的 same_slot_alternatives 是系統已確認和這門課可以替換的課名，不需要你處理，也不要把這些課選進 courses。possible_substitutes 是名稱相近、但系統不確定是否可替換的其他候選課或已修過的課（id 與課名）：請對照雙方的課程目標（objectives）判斷，若內容相近可以替換，就只把最適合的一門放進 courses，其他放進它的 alternatives；若內容其實不同（例如不同程度或不同主題）就都可以選。",
  "輸入中的「已修課程背景」只供你了解學生的程度，唯讀，不可放進 courses 或 alternatives（候選清單已經排除學生修過、以及和修過的課重複的課）。請依背景跳過學生已經會的基礎，從合適的程度開始：能力清單裡 level 為「有基礎」的能力，不要選入門、概論類的課；「進階」的能力選進階或專題實作類的課；「入門」的能力則從基礎課開始。",
  "skill 填該課主要對應的能力名稱，必須與能力清單中的名稱完全相同（繁體中文）。reason 用繁體中文一到兩句說明這門課對目標的幫助。",
  "courses 陣列請依建議修讀的先後順序排列（基礎在前、進階與整合在後）。",
  "order_reason 用繁體中文一句話說明這門課在整條路徑的先後順序中為什麼放在這個位置，著重先後與依賴關係，例如「需先具備程式設計基礎」「為後續資料庫與專案實作打底」「整合前面所學做出完整作品」。不要寫具體的學期或學年，因為實際學期由系統另外排定；也不要重複 reason 的內容。",
  "depends_on 只填同樣被你挑選、而且在內容上必須先修完才能修這門課的課程 id（例如先學程式設計基礎才能修物件導向）。不要把所有課程串成一條建議順序，大多數課應留空陣列。沒有就留空陣列。",
  "priority 1 為核心、2 為重要、3 為延伸。reason 使用繁體中文。",
  "依指定 JSON schema 回傳。",
].join("\n");

function clean(value: unknown, max: number) {
  return typeof value === "string" ? value.normalize("NFKC").replace(/\s+/gu, " ").trim().slice(0, max) : "";
}

function clampPriority(value: unknown) {
  const number = typeof value === "number" && Number.isFinite(value) ? Math.round(value) : 2;
  return Math.min(3, Math.max(1, number));
}

function records(value: unknown, key: string): Record<string, unknown>[] {
  const list = value && typeof value === "object" ? (value as Record<string, unknown>)[key] : undefined;
  return Array.isArray(list) ? list.filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === "object") : [];
}

export function validateSkillPlan(value: unknown): PathSkill[] {
  const skills: PathSkill[] = [];
  const names = new Set<string>();
  for (const item of records(value, "skills")) {
    const name = clean(item.name, 40);
    if (!name || names.has(name)) continue;
    const keywords = [...new Set((Array.isArray(item.keywords) ? item.keywords : [])
      .map((keyword) => clean(keyword, 40)).filter((keyword) => keyword.length >= 2))].slice(0, MAX_KEYWORDS);
    if (!keywords.length) keywords.push(name);
    names.add(name);
    const level = SKILL_LEVELS.find((candidate) => candidate === item.current_level);
    skills.push({
      name, keywords, priority: clampPriority(item.priority),
      ...(level ? { level, levelBasis: clean(item.level_basis, 120), confident: item.level_confident === true } : {}),
    });
    if (skills.length === MAX_SKILLS) break;
  }
  return skills.sort((left, right) => left.priority - right.priority);
}

export const MAX_QUESTIONS = 5;

// clean() folds full-width punctuation to ASCII (NFKC); question text is Chinese prose, so put it back.
const chineseText = (text: string) => text.replace(/(?<!\d),|,(?!\d)/gu, "，").replace(/\?/gu, "？").replace(/\(/gu, "（").replace(/\)/gu, "）");

// Stage one's full answer: the skills plus the questions worth asking. Without any transcript there
// is no evidence, so no skill counts as confident. Questions only survive for skills that are not
// confident, once per skill, with 2 to 4 valid options.
export function validateStageOne(value: unknown, hasEvidence: boolean): { skills: PathSkill[]; questions: SkillQuestion[] } {
  const skills = validateSkillPlan(value).map((skill) => ({ ...skill, confident: hasEvidence && skill.confident === true }));
  const byName = new Map(skills.map((skill) => [skill.name, skill]));
  const asked = new Set<string>();
  const questions: SkillQuestion[] = [];
  for (const item of records(value, "questions")) {
    const skill = clean(item.skill, 40);
    const question = chineseText(clean(item.question, 120));
    if (!question || asked.has(skill) || !byName.has(skill) || byName.get(skill)!.confident) continue;
    const options: SkillOption[] = [];
    for (const option of records(item, "options")) {
      const label = chineseText(clean(option.label, 60));
      const level = SKILL_LEVELS.find((candidate) => candidate === option.level);
      if (label && level && !options.some((existing) => existing.label === label)) options.push({ label, level });
    }
    if (options.length < 2) continue;
    asked.add(skill);
    questions.push({ id: "q" + (questions.length + 1), skill, question, options: options.slice(0, 4) });
    if (questions.length === MAX_QUESTIONS) break;
  }
  return { skills, questions };
}

// Turns the student's answers into skill levels. Answers are {questionId: optionIndex}; unknown ids,
// bad indexes and skipped questions are ignored, and a skill with clear transcript evidence keeps its
// level (the transcript wins).
export function applyAnswers(skills: readonly PathSkill[], questions: readonly SkillQuestion[], answers: unknown) {
  const source = answers && typeof answers === "object" ? answers as Record<string, unknown> : {};
  const applied: { skill: string; question: string; answer: string; level: SkillLevel }[] = [];
  const overrides = new Map<string, SkillOption>();
  for (const question of questions) {
    const index = source[question.id];
    const option = typeof index === "number" && Number.isInteger(index) ? question.options[index] : undefined;
    if (!option || skills.find(({ name }) => name === question.skill)?.confident) continue;
    overrides.set(question.skill, option);
    applied.push({ skill: question.skill, question: question.question, answer: option.label, level: option.level });
  }
  return {
    skills: skills.map((skill) => {
      const option = overrides.get(skill.name);
      return option ? { ...skill, level: option.level, levelBasis: "你的回答：「" + option.label + "」" } : skill;
    }),
    applied,
  };
}

// candidateIds are the courses the model may put in the path; alternativeIds (default: the same set)
// are the courses it may list as alternatives, which can include look-alikes of a slot.
export function validateCourseSelection(value: unknown, candidateIds: ReadonlySet<string>, skills: readonly PathSkill[], alternativeIds: ReadonlySet<string> = candidateIds): PathSelection[] {
  const skillNames = new Set(skills.map(({ name }) => name));
  const picked = new Map<string, PathSelection>();
  const rawAlternatives = new Map<string, unknown[]>();
  for (const item of records(value, "courses")) {
    const courseId = clean(item.course_id, 80);
    if (!candidateIds.has(courseId) || picked.has(courseId)) continue;
    const skill = clean(item.skill, 40);
    picked.set(courseId, {
      courseId,
      skill: skillNames.has(skill) ? skill : skills[0]?.name ?? skill,
      reason: clean(item.reason, 240),
      orderReason: clean(item.order_reason, 160),
      dependsOn: (Array.isArray(item.depends_on) ? item.depends_on : []).map((id) => clean(id, 80)),
      priority: clampPriority(item.priority),
      alternatives: [],
    });
    rawAlternatives.set(courseId, Array.isArray(item.alternatives) ? item.alternatives : []);
  }
  // Alternatives form groups with their course. A course belongs to one group at most and is
  // never both in the path and an alternative, so path courses are settled first.
  const grouped = new Set<string>();
  for (const [courseId, selection] of picked) {
    for (const entry of rawAlternatives.get(courseId) ?? []) {
      const object = entry && typeof entry === "object" ? entry as Record<string, unknown> : {};
      const alternativeId = clean(typeof entry === "string" ? entry : object.course_id, 80);
      if (!alternativeIds.has(alternativeId) || picked.has(alternativeId) || grouped.has(alternativeId)) continue;
      grouped.add(alternativeId);
      selection.alternatives.push({ courseId: alternativeId, note: clean(object.note, 160) });
      if (selection.alternatives.length === MAX_ALTERNATIVES) break;
    }
  }
  // Dependencies may only point at other selected courses.
  return [...picked.values()].map((selection) => ({
    ...selection,
    dependsOn: [...new Set(selection.dependsOn)].filter((id) => id !== selection.courseId && picked.has(id)),
  }));
}

// A group is satisfied when the student already took any course in it (the path course or
// one of its alternatives). Its slot leaves the path and courses that needed it lose that
// dependency. Returns what was dropped so the response can explain it.
export function dropSatisfiedGroups(selection: readonly PathSelection[], takenIds: ReadonlySet<string>) {
  const satisfied: { courseId: string; takenIds: string[] }[] = [];
  const dropped = new Set<string>();
  for (const item of selection) {
    const taken = [item.courseId, ...item.alternatives.map(({ courseId }) => courseId)].filter((id) => takenIds.has(id));
    if (!taken.length) continue;
    dropped.add(item.courseId);
    satisfied.push({ courseId: item.courseId, takenIds: taken });
  }
  const kept = selection.filter(({ courseId }) => !dropped.has(courseId))
    .map((item) => ({ ...item, dependsOn: item.dependsOn.filter((id) => !dropped.has(id)) }));
  return { selection: kept, satisfied };
}

type Ranked = { id: string };
export type CandidateCourse = { id: string; title: string; level?: string };

// Merges per-keyword search results into one candidate list. Higher-priority skills,
// earlier ranks and courses matched by several keywords score higher. Courses that share a
// title (parallel sections from different departments) collapse into the best one.
export function collectCandidates<T extends CandidateCourse>(
  skills: readonly PathSkill[], courses: ReadonlyMap<string, T>, search: (query: string) => readonly Ranked[],
  { limit = 48, perKeyword = 12 }: { limit?: number; perKeyword?: number } = {},
) {
  const scores = new Map<string, { score: number; skills: Set<string> }>();
  for (const skill of skills) {
    const weight = 4 - skill.priority;
    for (const keyword of [...new Set([skill.name, ...skill.keywords])]) {
      search(keyword).slice(0, perKeyword).forEach(({ id }, rank) => {
        const course = courses.get(id);
        if (!course) return;
        const entry = scores.get(id) ?? { score: 0, skills: new Set<string>() };
        entry.score += weight * (1 / (rank + 1) + 0.25) * (course.level === "研究所" ? 0.5 : 1);
        entry.skills.add(skill.name);
        scores.set(id, entry);
      });
    }
  }
  const ranked = [...scores].sort((left, right) => right[1].score - left[1].score || left[0].localeCompare(right[0]));
  const titles = new Set<string>();
  const result: { course: T; score: number; skills: string[] }[] = [];
  for (const [id, { score, skills: matched }] of ranked) {
    const course = courses.get(id);
    if (!course) continue;
    const title = titleKey(course.title);
    if (titles.has(title)) continue;
    titles.add(title);
    result.push({ course, score, skills: [...matched] });
    if (result.length === limit) break;
  }
  return result;
}

// Grades that mean the student already finished the course (not withdrawn, pending or failed).
export function isCompletedGrade(grade: string) {
  const value = grade.normalize("NFKC").trim();
  if (!value || /未登錄|退選|停修|^W|^I(?:P)?$/iu.test(value)) return false;
  return !/^\d{1,3}(?:\.\d+)?$/u.test(value) || Number(value) >= 60;
}

export function titleKey(value: string) {
  return value.normalize("NFKC").toLowerCase().replace(/[\s\p{P}\p{S}]/gu, "");
}

// Titles named in an NCCU prerequisite text such as
// "[ 程式設計一(單學期)(修習且及格)] 及 [ 資料結構(單學期)(修習且及格) 或 ...]".
export function prerequisiteTitles(text: string | null | undefined) {
  if (!text || text.trim() === "無先修設定") return [];
  const normalized = text.normalize("NFKC");
  const titles = [...normalized.matchAll(/\[([^\]]+)\]/gu)].flatMap(([, group]) => group.split(/\s+或\s+|(?<=\))\s*或\s*/u))
    .map((item) => item.replace(/\((?:單學期|全學年)\)\s*\((?:修習且及格|有修即可)\)\s*$/u, "").trim())
    .filter(Boolean);
  return [...new Set(titles)];
}

// Infers whether a course is usually offered in the first (fall) or second (spring)
// semester from its historical terms such as "114-1".
export function inferOfferingTerm(offeredTerms: readonly string[] | null | undefined): PathTermKind {
  let fall = 0;
  let spring = 0;
  for (const term of offeredTerms ?? []) {
    const semester = /^\d{2,3}-([12])$/u.exec(term.trim())?.[1];
    if (semester === "1") fall += 1;
    else if (semester === "2") spring += 1;
  }
  if (!fall && !spring) return "unknown";
  // The catalog and the spring snapshots only cover part of the spring offerings, so a
  // course recorded only in fall semesters may still run in spring: treat it as either.
  // A course recorded only in spring is positive evidence that it is spring-only.
  if (!fall) return "spring";
  if (spring && spring >= fall * 4) return "spring";
  return "either";
}

export const termKindLabels: Record<PathTermKind, string> = {
  fall: "通常上學期開", spring: "通常下學期開", either: "開課學期不限", unknown: "開課學期待確認",
};

// The next semester students can still plan for. NCCU's academic year starts in August
// (ROC year = AD year - 1911). During the first semester (Aug-Jan) the next one is "-2".
export function nextNccuTerm(now: Date) {
  const year = now.getFullYear();
  const month = now.getMonth() + 1;
  if (month >= 8) return { year: year - 1911, semester: 2 as const };
  if (month === 1) return { year: year - 1912, semester: 2 as const };
  return { year: year - 1911, semester: 1 as const };
}

export function planTerms(start: { year: number; semester: 1 | 2 }, count: number): PathTerm[] {
  const terms: PathTerm[] = [];
  let { year, semester } = start;
  for (let index = 0; index < count; index += 1) {
    terms.push({ term: year + "-" + semester, label: year + " 學年" + (semester === 1 ? "上" : "下") + "學期" });
    if (semester === 2) year += 1;
    semester = semester === 1 ? 2 : 1;
  }
  return terms;
}

export function parsePlanTerm(term: string) {
  const match = /^(\d{2,3})-([12])$/u.exec(term);
  return match ? { year: Number(match[1]), semester: Number(match[2]) as 1 | 2 } : undefined;
}

function fitsTerm(kind: PathTermKind, term: string) {
  if (kind === "either" || kind === "unknown") return true;
  return term.endsWith(kind === "fall" ? "-1" : "-2");
}

// Places courses into the given terms. Prerequisites go to an earlier term, a course is only
// placed in the semester it is usually offered, and each term stays within the credit cap
// (a single course larger than the cap may still take an empty term). Higher-priority courses
// and the prerequisites they need are placed first; whatever does not fit is returned in
// overflow with the reason.
export function scheduleLearningPath(courses: readonly PathCourse[], terms: readonly PathTerm[], creditCap = DEFAULT_CREDIT_CAP): PathPlan {
  const cap = Number.isFinite(creditCap) && creditCap > 0 ? creditCap : DEFAULT_CREDIT_CAP;
  const byId = new Map(courses.map((course) => [course.id, course]));
  const notes: string[] = [];
  const deps = new Map(courses.map((course) => [course.id, new Set(course.dependsOn.filter((id) => id !== course.id && byId.has(id)))]));

  // Break dependency cycles deterministically: drop the edges of the lowest-priority course in a cycle.
  for (;;) {
    const visiting = new Set<string>();
    const done = new Set<string>();
    let cycle: string[] | undefined;
    const visit = (id: string, path: string[]) => {
      if (cycle || done.has(id)) return;
      if (visiting.has(id)) { cycle = path.slice(path.indexOf(id)); return; }
      visiting.add(id);
      for (const dep of deps.get(id) ?? []) visit(dep, [...path, dep]);
      visiting.delete(id);
      done.add(id);
    };
    for (const course of courses) visit(course.id, [course.id]);
    if (!cycle) break;
    const weakest = [...cycle].sort((left, right) => (byId.get(right)?.priority ?? 0) - (byId.get(left)?.priority ?? 0) || left.localeCompare(right))[0];
    deps.set(weakest, new Set());
    notes.push((byId.get(weakest)?.title ?? weakest) + " 的先後順序互相依賴，已忽略它的先修關係。");
  }

  // A prerequisite inherits the priority of the most important course that needs it.
  const effective = new Map(courses.map((course) => [course.id, course.priority]));
  for (let pass = 0; pass < courses.length; pass += 1) {
    let changed = false;
    for (const course of courses) {
      for (const dep of deps.get(course.id) ?? []) {
        const value = Math.min(effective.get(dep) ?? 3, effective.get(course.id) ?? 3);
        if (value < (effective.get(dep) ?? 3)) { effective.set(dep, value); changed = true; }
      }
    }
    if (!changed) break;
  }
  const order = (left: PathCourse, right: PathCourse) => (effective.get(left.id) ?? 3) - (effective.get(right.id) ?? 3)
    || left.priority - right.priority || courses.indexOf(left) - courses.indexOf(right);

  const placedAt = new Map<string, number>();
  const planned = terms.map((term) => ({ ...term, courses: [] as PathCourse[], credits: 0 }));
  planned.forEach((slot, index) => {
    const ready = courses.filter((course) => !placedAt.has(course.id) && fitsTerm(course.term, slot.term)
      && [...(deps.get(course.id) ?? [])].every((dep) => (placedAt.get(dep) ?? Infinity) < index)).sort(order);
    for (const course of ready) {
      const credits = Math.max(0, course.credits);
      if (slot.credits + credits > cap && slot.courses.length) continue;
      slot.courses.push(course);
      slot.credits += credits;
      placedAt.set(course.id, index);
    }
  });

  const overflow = courses.filter((course) => !placedAt.has(course.id)).sort(order).map((course) => {
    const missing = [...(deps.get(course.id) ?? [])].filter((dep) => !placedAt.has(dep));
    const earliest = Math.max(-1, ...[...(deps.get(course.id) ?? [])].map((dep) => placedAt.get(dep) ?? -1)) + 1;
    const fitting = planned.filter(({ term }, index) => index >= earliest && fitsTerm(course.term, term));
    let overflowReason: PathOverflowReason;
    let explanation: string;
    if (missing.length) {
      overflowReason = "prerequisite";
      explanation = "要先修完 " + missing.map((id) => byId.get(id)?.title ?? id).join("、") + "，在設定的學期數內排不下。";
    } else if (!planned.some(({ term }) => fitsTerm(course.term, term))) {
      overflowReason = "term";
      explanation = (course.term === "fall" ? "這門課通常只在上學期開，" : "這門課通常只在下學期開，") + "規劃的學期裡沒有對應學期。";
    } else if (!fitting.length) {
      overflowReason = "semesters";
      explanation = "要排在先修課之後，已超出設定的學期數。";
    } else {
      overflowReason = "credits";
      explanation = "每學期 " + cap + " 學分的上限內放不下，優先度較低所以移到延伸選修。";
    }
    return { ...course, overflowReason, explanation };
  });
  if (overflow.length) notes.push("有 " + overflow.length + " 門課在 " + terms.length + " 個學期內排不下，列為延伸選修。增加學期數或每學期學分上限可以排進更多課。");
  return { terms: planned, overflow, creditCap: cap, notes };
}
