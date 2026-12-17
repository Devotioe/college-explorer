// AI learning path: the LLM only turns a goal into skills and picks courses from a
// retrieved candidate list. Everything here is deterministic so it can be unit-tested
// and rerun on the client when the user changes the number of semesters.

import type { School } from "./home-school";
import type { PathLayout } from "./ai-learning-path-layout";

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
// What the student asked for on top of a loaded path: extend it, or replace it with a new goal.
export type PathMode = "extend" | "replace";
// The path that is on screen when the student presses 產生: goal, skills and where each course sits.
export type CurrentPath = { goal: string; startTerm: string; skills: PathSkill[]; layout: PathLayout };
export type PathAlternativeChoice = { courseId: string; note: string };
export type PathSelection = {
  courseId: string; skill: string; reason: string; orderReason: string; dependsOn: string[]; priority: number;
  alternatives: PathAlternativeChoice[];
};
// A course that can take the place of a path course (similar content). It carries what the
// card needs and what a swap needs to turn it into a path course.
export type PathAlternative = {
  id: string; school?: School; code: string; title: string; credits: number; department: string; level?: string;
  term: PathTermKind; note: string; notes: string[]; dependsOn: string[];
};
export type PathCourse = {
  id: string; school?: School; code: string; title: string; credits: number; department: string; level?: string;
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
  mode: { type: "string", enum: ["extend", "replace"] },
  mode_reason: { type: "string" },
});

export const courseSelectionSchema = schemaObject({
  comment: { type: "string" },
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
  "mode 與 mode_reason：只有輸入附有「目前的學習路徑」時才需要判斷；沒有時 mode 填 replace、mode_reason 填空字串。",
  "依指定 JSON schema 回傳。",
].join("\n");

// Appended to the stage-two instructions when courses from both schools are candidates. home and
// other are the school names ("政大" / "清大"), each candidate carries its school.
export function schoolSelectionInstructions(home: string, other: string) {
  return [
    "學生的本校是" + home + "，候選課程也包含外校（" + other + "）的課，每筆候選的 school 欄位標明所屬學校。",
    "內容相近時優先選本校的課；只有外校的課明顯更適合這個目標、或本校沒有對應的課時，才選外校的課。不要為了湊外校課而挑課。",
    "外校課程沒有開課學期資料（term 未知）時，視為每學期都可以修；reason 不用特別說明這點。",
  ].join("\n");
}

// Appended to the stage-two instructions when the student extends a path that already exists.
export const extendSelectionInstructions = [
  "這次是在學生「既有的學習路徑」上延伸：既有路徑的課程已定案，不可重選、不可更動，也不在候選裡。",
  "只從候選課程挑出要「新增」的課，補足這次要求的新能力；不要為了湊數而挑課。",
  "新增課程若需要先修既有路徑中的課，depends_on 可以填那門既有課程的 id；skill 填能力清單中的名稱。",
].join("\n");

// Appended to the stage-one instructions when a path is already on screen. forced is set when the
// student picked the mode (redo with the other one), so the model only follows it.
export function currentPathInstructions(forced?: PathMode) {
  return forced === "extend" ? [
    "輸入附有學生「目前的學習路徑」。學生已指定要「延伸」這條路徑：mode 填 extend，mode_reason 填「使用者指定」。",
    "skills 只列出學生這次的要求新增或加強的能力；已經在目前路徑中的能力請沿用同樣的名稱。",
  ].join("\n") : forced === "replace" ? [
    "輸入附有學生「目前的學習路徑」，但學生已指定要「換新目標」：mode 填 replace，mode_reason 填「使用者指定」，skills 完全依這次的目標拆解，不要參考目前路徑。",
  ].join("\n") : [
    "輸入附有學生「目前的學習路徑」。請依這次的要求判斷 mode：",
    "- extend：要求是在目前路徑上補充，例如加入新主題、加深某一塊、調整範圍。skills 只列出這次新增或加強的能力；已經在目前路徑中的能力請沿用同樣的名稱。",
    "- replace：要求是和目前路徑不同的目標（例如目前是資料分析、這次想做遊戲）。skills 完全依新目標拆解，不要參考目前路徑。",
    "這次的目標和目前路徑的目標幾乎相同時，視為重新產生，選 replace。沒把握時選 replace。mode_reason 用繁體中文一句話說明判斷的理由。",
  ].join("\n");
}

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
  "若課程屬於系列課程或有官方先修順序（例如（一）（二）（三）、I / II / III、上／下、初級／中級／高級），且學生尚未修過前面階段，必須把前面的（一）（二）也一起選入並用 depends_on 串接先後順序，絕不可跳過（一）（二）直接排（三）。",
  "comment 用繁體中文 2 到 4 句給學生最誠實的整體評語：坦白說明這組課程能幫他達到什麼程度、有哪些目標是校內課程涵蓋不到或學期／學分內還不夠的（例如沒有日文基礎卻想申請日本大學，即使排了校內日文課，也要老實提醒校內課程通常只夠基礎到中階，距離留學或專業門檻還需要自己到網路自學、補資源或考檢定），不要只講好聽話。",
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
export type StageOneOptions = { current?: boolean; existing?: readonly PathSkill[]; forcedMode?: PathMode };

const skillKey = (name: string) => name.normalize("NFKC").trim().toLowerCase();

export function validateStageOne(value: unknown, hasEvidence: boolean, options: StageOneOptions = {}): {
  skills: PathSkill[]; questions: SkillQuestion[]; mode: PathMode; modeReason: string;
} {
  // Without a path on screen there is nothing to extend.
  const raw = value && typeof value === "object" ? (value as Record<string, unknown>).mode : undefined;
  const mode: PathMode = !options.current ? "replace" : options.forcedMode ?? (raw === "extend" ? "extend" : "replace");
  const modeReason = !options.current ? "" : options.forcedMode ? "使用者指定" : clean(value && typeof value === "object" ? (value as Record<string, unknown>).mode_reason : "", 160);
  const known = new Map((mode === "extend" ? options.existing ?? [] : []).map((skill) => [skillKey(skill.name), skill]));
  // A skill that is already on the path keeps its level; only new skills may be asked about.
  const skills = validateSkillPlan(value).map((skill): PathSkill => {
    const existing = known.get(skillKey(skill.name));
    if (existing?.level) return { ...skill, level: existing.level, levelBasis: existing.levelBasis, confident: true };
    return { ...skill, confident: hasEvidence && skill.confident === true };
  });
  const byName = new Map(skills.map((skill) => [skill.name, skill]));
  const asked = new Set<string>();
  const questions: SkillQuestion[] = [];
  for (const item of records(value, "questions")) {
    const skill = clean(item.skill, 40);
    const question = chineseText(clean(item.question, 120));
    if (!question || asked.has(skill) || !byName.has(skill) || byName.get(skill)!.confident) continue;
    const choices: SkillOption[] = [];
    for (const option of records(item, "options")) {
      const label = chineseText(clean(option.label, 60));
      const level = SKILL_LEVELS.find((candidate) => candidate === option.level);
      if (label && level && !choices.some((existing) => existing.label === label)) choices.push({ label, level });
    }
    if (choices.length < 2) continue;
    asked.add(skill);
    questions.push({ id: "q" + (questions.length + 1), skill, question, options: choices.slice(0, 4) });
    if (questions.length === MAX_QUESTIONS) break;
  }
  return { skills, questions, mode, modeReason };
}

export const MAX_MERGED_SKILLS = 12;

// Extend mode: the skills already on the path stay as they are (a same-named new skill only adds
// keywords); skills that are new are appended.
export function mergeSkills(existing: readonly PathSkill[], fresh: readonly PathSkill[]): PathSkill[] {
  const merged = existing.map((skill) => ({ ...skill }));
  const index = new Map(merged.map((skill, position) => [skillKey(skill.name), position]));
  for (const skill of fresh) {
    const position = index.get(skillKey(skill.name));
    if (position === undefined) {
      if (merged.length < MAX_MERGED_SKILLS) { index.set(skillKey(skill.name), merged.length); merged.push({ ...skill }); }
    } else {
      merged[position] = { ...merged[position], keywords: [...new Set([...merged[position].keywords, ...skill.keywords])].slice(0, MAX_KEYWORDS) };
    }
  }
  return merged;
}

const TERM_ID = /^\d{3}-[12]$/u;
export const MAX_CURRENT_COURSES = 60;

// The current path as the client reports it. Text is cleaned and every course id must be a real
// course (isRealCourse), so only known courses and short plain text can reach a prompt.
export function sanitizeCurrentPath(value: unknown, isRealCourse: (id: string) => boolean): { ok: true; current: CurrentPath } | { ok: false; error: string } {
  const fail = (error: string) => ({ ok: false as const, error });
  if (!value || typeof value !== "object") return fail("目前的學習路徑資料有誤。");
  const source = value as Record<string, unknown>;
  const goal = clean(source.goal, 300);
  if (goal.length < 2) return fail("目前的學習路徑缺少學習目標。");
  if (typeof source.startTerm !== "string" || !TERM_ID.test(source.startTerm)) return fail("目前的學習路徑缺少起始學期。");
  const layout = source.layout && typeof source.layout === "object" ? source.layout as Record<string, unknown> : null;
  const termsSource = layout?.terms && typeof layout.terms === "object" && !Array.isArray(layout.terms) ? layout.terms as Record<string, unknown> : null;
  if (!layout || !termsSource || !Array.isArray(layout.overflow)) return fail("目前的學習路徑排課資料有誤。");
  const seen = new Set<string>();
  const ids = (list: unknown): string[] | null => {
    if (!Array.isArray(list)) return null;
    const result: string[] = [];
    for (const id of list) {
      if (typeof id !== "string" || !isRealCourse(id) || seen.has(id)) return null;
      seen.add(id);
      result.push(id);
    }
    return result;
  };
  const terms: Record<string, string[]> = {};
  for (const [term, list] of Object.entries(termsSource)) {
    const parsed = TERM_ID.test(term) ? ids(list) : null;
    if (!parsed) return fail("目前的學習路徑含有不存在的課程或學期，請改用「換新目標」。");
    terms[term] = parsed;
  }
  const overflow = ids(layout.overflow);
  if (!overflow) return fail("目前的學習路徑含有不存在的課程，請改用「換新目標」。");
  if (!seen.size || seen.size > MAX_CURRENT_COURSES) return fail("目前的學習路徑課程數量不正確。");
  const skills: PathSkill[] = [];
  for (const item of Array.isArray(source.skills) ? source.skills.slice(0, MAX_MERGED_SKILLS) : []) {
    if (!item || typeof item !== "object") continue;
    const entry = item as Record<string, unknown>;
    const name = clean(entry.name, 40);
    if (!name || skills.some((skill) => skillKey(skill.name) === skillKey(name))) continue;
    const keywords = [...new Set((Array.isArray(entry.keywords) ? entry.keywords : []).map((keyword) => clean(keyword, 40)).filter((keyword) => keyword.length >= 2))].slice(0, MAX_KEYWORDS);
    const level = SKILL_LEVELS.find((candidate) => candidate === entry.level);
    skills.push({ name, keywords: keywords.length ? keywords : [name], priority: clampPriority(entry.priority), ...(level ? { level, levelBasis: clean(entry.levelBasis, 120) } : {}) });
  }
  return { ok: true, current: { goal, startTerm: source.startTerm, skills, layout: { terms, overflow } } };
}

// The compact summary stage one and stage two read: goal, skills with levels, courses per semester.
// Titles come from the catalog, not from the client.
export function describeCurrentPath(current: CurrentPath, titleOf: (id: string) => string) {
  const list = (ids: readonly string[]) => ids.map((id) => id + " " + titleOf(id)).join("、");
  const lines = ["目前的學習路徑：", "目標：" + current.goal];
  if (current.skills.length) lines.push("能力：" + current.skills.map(({ name, level }) => name + (level ? "（" + level + "）" : "")).join("、"));
  for (const [term, ids] of Object.entries(current.layout.terms)) if (ids.length) lines.push(term + "：" + list(ids));
  if (current.layout.overflow.length) lines.push("延伸選修：" + list(current.layout.overflow));
  return lines.join("\n");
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

export function validateCourseSelectionComment(value: unknown) {
  return value && typeof value === "object" ? clean((value as Record<string, unknown>).comment, 500) : "";
}

// candidateIds are the courses the model may put in the path; alternativeIds (default: the same set)
// are the courses it may list as alternatives, which can include look-alikes of a slot.
export function validateCourseSelection(value: unknown, candidateIds: ReadonlySet<string>, skills: readonly PathSkill[], alternativeIds: ReadonlySet<string> = candidateIds, fixedIds: ReadonlySet<string> = new Set()): PathSelection[] {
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
  // Dependencies may only point at other selected courses, or at courses already fixed on the path.
  return [...picked.values()].map((selection) => ({
    ...selection,
    dependsOn: [...new Set(selection.dependsOn)].filter((id) => id !== selection.courseId && (picked.has(id) || fixedIds.has(id))),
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
  { limit = 48, perKeyword = 12, weight }: { limit?: number; perKeyword?: number; weight?: (course: T) => number } = {},
) {
  const scores = new Map<string, { score: number; skills: Set<string> }>();
  for (const skill of skills) {
    const skillWeight = 4 - skill.priority;
    for (const keyword of [...new Set([skill.name, ...skill.keywords])]) {
      search(keyword).slice(0, perKeyword).forEach(({ id }, rank) => {
        const course = courses.get(id);
        if (!course) return;
        const entry = scores.get(id) ?? { score: 0, skills: new Set<string>() };
        entry.score += skillWeight * (1 / (rank + 1) + 0.25) * (course.level === "研究所" ? 0.5 : 1) * (weight?.(course) ?? 1);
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
export function nextAcademicTerm(now: Date) {
  const year = now.getFullYear();
  const month = now.getMonth() + 1;
  if (month >= 8) return { year: year - 1911, semester: 2 as const };
  if (month === 1) return { year: year - 1912, semester: 2 as const };
  return { year: year - 1911, semester: 1 as const };
}

// NCCU and NTHU share the ROC academic-year calendar, so one function serves both schools.
export const nextNccuTerm = nextAcademicTerm;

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
// locked (extend mode): course id -> the term it stays in, or null when it stays in the overflow
// list. Locked courses are in courses, are never moved, and take their credits from the terms first.
export function scheduleLearningPath(courses: readonly PathCourse[], terms: readonly PathTerm[], creditCap = DEFAULT_CREDIT_CAP, locked?: ReadonlyMap<string, string | null>): PathPlan {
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
    for (const [id, term] of locked ?? []) {
      const course = byId.get(id);
      if (term !== slot.term || !course) continue;
      slot.courses.push(course);
      slot.credits += Math.max(0, course.credits);
      placedAt.set(id, index);
    }
  });
  planned.forEach((slot, index) => {
    const ready = courses.filter((course) => !placedAt.has(course.id) && !locked?.has(course.id) && fitsTerm(course.term, slot.term)
      && [...(deps.get(course.id) ?? [])].every((dep) => (placedAt.get(dep) ?? Infinity) < index)).sort(order);
    for (const course of ready) {
      const credits = Math.max(0, course.credits);
      if (slot.credits + credits > cap && slot.courses.length) continue;
      slot.courses.push(course);
      slot.credits += credits;
      placedAt.set(course.id, index);
    }
  });

  const overflow = courses.filter((course) => !placedAt.has(course.id) && !locked?.has(course.id)).sort(order).map((course) => {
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

// Extend mode: fixed courses (already on the path) keep their semester or overflow place exactly;
// the new courses go into whatever capacity is left, with the same rules as a fresh schedule
// (prerequisites earlier, usual offering term, credit cap, semester limit).
export function extendLearningPath(fixed: readonly PathCourse[], layout: PathLayout, additions: readonly PathCourse[], terms: readonly PathTerm[], creditCap = DEFAULT_CREDIT_CAP) {
  const known = new Set(fixed.map(({ id }) => id));
  const locked = new Map<string, string | null>();
  for (const { term } of terms) for (const id of layout.terms[term] ?? []) if (known.has(id) && !locked.has(id)) locked.set(id, term);
  for (const id of [...layout.overflow, ...fixed.map((course) => course.id)]) if (known.has(id) && !locked.has(id)) locked.set(id, null);
  const plan = scheduleLearningPath([...fixed, ...additions.filter(({ id }) => !known.has(id))], terms, creditCap, locked);
  const fixedOverflow = [...locked].filter(([, term]) => term === null).map(([id]) => id);
  return {
    layout: {
      terms: Object.fromEntries(plan.terms.map((slot) => [slot.term, slot.courses.map(({ id }) => id)])),
      overflow: [...fixedOverflow, ...plan.overflow.map(({ id }) => id)],
    } satisfies PathLayout,
    overflow: plan.overflow,
    notes: plan.notes,
  };
}
