import { normalizeNccuCourseCode } from "./nccu-course-code.mjs";
import { courseSearchSubject, normalizeCourseSearch as normalize } from "./course-search-query.mjs";

// Query aliases describe an intent. Direct course terms can omit shorthand
// that is useful in a query but too broad to establish course relevance.
type Concept = { topic: string; query: readonly string[]; direct?: readonly string[]; related: readonly string[]; paraphrase?: RegExp };

const financialStatementTerms = [
  "財務報表分析", "財報分析", "財務報表", "financial statement analysis", "financial statements", "financial statement",
] as const;

const concepts: readonly Concept[] = [
  { topic: "行動應用開發", query: ["app", "手機應用", "行動應用", "應用程式", "mobile app", "android", "ios"], related: ["程式設計", "軟體開發", "人機互動", "programming", "software development"] },
  { topic: "程式與軟體", query: ["寫程式", "程式設計", "軟體工程", "coding", "programming", "software engineering"], related: ["資料結構", "演算法", "python", "javascript", "軟體開發"] },
  { topic: "資料分析", query: ["資料分析", "數據分析", "資料科學", "data analytics", "data analysis", "data science"], related: ["統計學", "量化方法", "資料探勘", "資料採掘", "statistics", "data mining", "資料視覺化", "data visualization"] },
  {
    topic: "資料視覺化",
    query: ["資料視覺化", "數據視覺化", "數據可視化", "資訊視覺化", "data visualization", "data visualisation", "information visualization", "information visualisation"],
    related: ["圖表設計", "統計圖表", "視覺化設計", "visualization design", "資料分析", "data analysis"],
    paraphrase: /(?:表格|數據|資料|\bexcel\b|\bcsv\b)[^。！？；]{0,18}(?:圖表|視覺化|畫成圖)|(?:圖表|視覺化|畫(?:圖|成圖))[^。！？；]{0,12}(?:表格|數據|資料|\bexcel\b|\bcsv\b)|\b(?:plot|chart|visuali[sz]e)\b[^.!?;]{0,24}\b(?:data|spreadsheet|csv)\b/u,
  },
  { topic: "人工智慧", query: ["ai", "人工智慧", "人工智能", "artificial intelligence"], related: ["機器學習", "深度學習", "神經網路", "自然語言處理", "machine learning", "deep learning", "neural networks", "natural language processing"] },
  {
    topic: "機器學習",
    query: ["機器學習", "machine learning"],
    related: ["統計學習", "資料探勘", "深度學習", "神經網路", "人工智慧", "statistical learning", "data mining", "deep learning", "neural networks", "artificial intelligence"],
    paraphrase: /(?:從|用|靠|根據|透過)[^。！？；]{0,8}(?:範例|樣本|例子|資料|數據)[^。！？；]{0,12}(?:(?:找|學|辨認|辨識|發現)[^。！？；]{0,6}(?:規律|模式|特徵)|訓練(?:電腦|模型))|\b(?:learn|find|discover|recognize)\b[^.!?;]{0,25}\bpatterns\b[^.!?;]{0,16}\b(?:examples|data|samples)\b/u,
  },
  { topic: "深度學習", query: ["深度學習", "deep learning"], related: ["神經網路", "機器學習", "neural networks", "machine learning"] },
  { topic: "資料治理", query: ["資料治理", "資料保護", "資料隱私", "data governance", "data privacy", "個資"], related: ["資訊倫理", "資訊政策", "隱私權", "個人資料保護", "資料管理"] },
  { topic: "環境與永續", query: ["永續", "氣候變遷", "淨零", "esg", "sustainability", "climate change"], related: ["環境治理", "環境政策", "碳排放", "再生能源", "碳盤查"] },
  { topic: "政策、法律與治理", query: ["公共政策", "公共議題", "政策分析", "科技法律", "public policy", "policy analysis"], related: ["公共行政", "政策評估", "公共治理", "法規"] },
  { topic: "互動設計", query: ["使用者體驗", "介面設計", "互動設計", "人機互動", "ux", "user experience"], related: ["設計思考", "使用者研究", "原型設計", "human computer interaction"] },
  { topic: "資訊安全", query: ["資安", "資訊安全", "網路安全", "cybersecurity", "information security"], related: ["密碼學", "網路防禦", "cryptography"] },
  {
    topic: "財務報表分析",
    query: [...financialStatementTerms, "財報", "資產負債表", "損益表", "現金流量表", "balance sheet", "income statement", "cash flow statement"],
    direct: financialStatementTerms,
    related: [
      "財務報導", "初級會計學", "基礎會計", "會計學", "財務會計", "資產負債表", "損益表", "現金流量表",
      "financial reporting", "financial accounting", "fundamental accounting", "balance sheet", "income statement", "cash flow statement",
    ],
  },
  { topic: "金融與投資", query: ["理財", "投資", "金融", "finance", "investment"], related: ["財務管理", "資產定價", "金融市場", "投資組合"] },
];

type SearchCourse = {
  id: string; code: string; titleZh: string; titleEn: string; department: string;
  teacher?: string | null;
  topics: string[]; description?: string | null; objectives?: string | null; syllabusUrl?: string | null; school: string; level?: string;
};
type Source = "課名" | "課號" | "授課教師" | "開課單位" | "課程標籤" | "課程簡介" | "課程目標／大綱";
type SearchField = { source: Source; value: string; normalized: string; weight: number };
type Evidence = { topic?: string; queryTerm: string; matchedTerm: string; source: Source; excerpt: string; related: boolean };
export type CourseRecommendation = { id: string; evidence: Evidence[]; syllabusUrl?: string };

// Whether a term is plain ASCII words, remembered per term because the same few
// terms are checked against every field of every course.
const wholeWordTerms = new Map<string, boolean>();

function indexOfTerm(text: string, term: string): number {
  let wholeWord = wholeWordTerms.get(term);
  if (wholeWord === undefined) {
    wholeWord = /^[a-z\d ]+$/u.test(term);
    if (wholeWordTerms.size < 10_000) wholeWordTerms.set(term, wholeWord);
  }
  let at = text.indexOf(term);
  while (at >= 0) {
    if (!wholeWord || !(/[a-z0-9]/u.test(text[at - 1] ?? "") || /[a-z0-9]/u.test(text[at + term.length] ?? ""))) return at;
    at = text.indexOf(term, at + term.length);
  }
  return -1;
}

// The pieces a term is made of: each character other than ASCII letters, digits and
// spaces, plus each adjacent pair of ASCII letters or digits. A text that contains a
// term contains all of its pieces, so a course whose fields lack one of them cannot
// match the term, and the substring search can be skipped without changing results.
function termPieces(text: string, add: (piece: string) => void) {
  let previous = "";
  for (const char of text) {
    const code = char.codePointAt(0)!;
    const ascii = (code >= 0x61 && code <= 0x7a) || (code >= 0x30 && code <= 0x39);
    if (ascii) {
      if (previous) add(previous + char);
      previous = char;
      continue;
    }
    previous = "";
    if (char !== " " && (code < 0xd800 || code > 0xdfff)) add(char);
  }
}

// Which courses of an index contain each piece, as bit sets over the courses' positions.
// Built on first use; shared by every filtered list taken from the same index.
class PieceIndex {
  #courses: readonly { fields: readonly SearchField[] }[];
  #pieces?: Map<string, Uint32Array>;
  #terms = new Map<string, Uint32Array | null>();

  constructor(courses: readonly { fields: readonly SearchField[] }[]) {
    this.#courses = courses;
  }

  #build() {
    const pieces = new Map<string, Uint32Array>();
    const words = Math.ceil(this.#courses.length / 32);
    this.#courses.forEach(({ fields }, slot) => {
      const bit = 1 << (slot & 31);
      const word = slot >> 5;
      for (const { normalized } of fields) termPieces(normalized, (piece) => {
        let set = pieces.get(piece);
        if (!set) pieces.set(piece, set = new Uint32Array(words));
        set[word] |= bit;
      });
    });
    return pieces;
  }

  // Courses that might contain the term, or null when the term has no pieces to check.
  #candidates(term: string) {
    if (this.#terms.has(term)) return this.#terms.get(term)!;
    const pieces = this.#pieces ??= this.#build();
    let result: Uint32Array | null = null;
    termPieces(term, (piece) => {
      const set = pieces.get(piece) ?? new Uint32Array(Math.ceil(this.#courses.length / 32));
      if (!result) result = set.slice();
      else for (let i = 0; i < result.length; i += 1) result[i] &= set[i];
    });
    if (this.#terms.size >= 5_000) this.#terms.clear();
    this.#terms.set(term, result);
    return result;
  }

  mayContain(slot: number, term: string) {
    const candidates = this.#candidates(term);
    return !candidates || (candidates[slot >> 5] & (1 << (slot & 31))) !== 0;
  }
}

export function indexRecommendationCourses<T extends SearchCourse>(courses: readonly T[]) {
  const entries = courses.map((course, slot) => {
    const sources: [Source, string | null | undefined, number][] = [
      ["課名", course.titleZh, 9], ["課名", course.titleEn, 9],
      ["授課教師", course.teacher, 6],
      ["課程簡介", course.description, 5], ["課程目標／大綱", course.objectives, 4],
      ...course.topics.map((topic): [Source, string, number] => ["課程標籤", topic, 3]),
      ["開課單位", course.department, 2],
    ];
    const fields = sources.flatMap(([source, value, weight]): SearchField[] => value?.trim()
      ? [{ source, value: value.normalize("NFKC").replace(/\s+/gu, " ").trim(), normalized: normalize(value), weight }]
      : []);
    const code = normalize(course.code).replace(/[\s-]+/gu, "");
    return { course, fields, slot, code, pieces: undefined as unknown as PieceIndex };
  });
  const pieces = new PieceIndex(entries);
  for (const entry of entries) entry.pieces = pieces;
  return entries;
}

function matchEvidence(field: SearchField, term: string, at: number, queryTerm: string, related: boolean, topic?: string): Evidence {
  const start = Math.max(0, at - 28);
  const end = Math.min(field.value.length, at + term.length + 58);
  return {
    topic, queryTerm, matchedTerm: field.value.slice(at, at + term.length), source: field.source, related,
    excerpt: `${start ? "…" : ""}${field.value.slice(start, end)}${end < field.value.length ? "…" : ""}`,
  };
}

type MayContain = (term: string) => boolean;

function match(fields: SearchField[], terms: readonly string[], queryTerm: string, related: boolean, topic?: string, mayContain?: MayContain) {
  const possible = mayContain ? terms.filter(mayContain) : terms;
  if (!possible.length) return;
  for (const field of fields) {
    for (const term of possible) {
      const at = field.source === "課程標籤" ? (field.normalized === term ? 0 : -1) : indexOfTerm(field.normalized, term);
      if (at >= 0) return {
        score: field.weight * (related ? 0.55 : 1),
        evidence: matchEvidence(field, term, at, queryTerm, related, topic),
      };
    }
  }
}

function matchIntent(fields: SearchField[], { concept, term }: { concept: Concept; term: string }, mayContain?: MayContain) {
  return match(fields, concept.direct ?? concept.query, term, false, concept.topic, mayContain)
    ?? match(fields, concept.related, term, true, concept.topic, mayContain);
}

const queryFiller = /(?:相關的?|的課程?|大學部|研究所|英文授課|英語授課|中文授課|清大|政大)|\b(?:courses? about|courses? on)\b/gu;
const englishConnectors = /^(?:and|for|from|in|of|on|or|the|to|with)$/u;
const subjectSegmenter = new Intl.Segmenter("zh-Hant", { granularity: "word" });
const requestWords = new Set([
  "我 我們 我想 想 也想 要 先 試試 想要 想找 想學 請問 麻煩 幫我 推薦 能否 可以 可不可以 有沒有 哪裡 有哪些 什麼 這方面 不知道 想知道 學校 可以嗎 好嗎",
  "下學期 這學期 平常 比較 特別 很有 有興趣 興趣 東西 最近 有關 關於 相關 適合 開始 一點 課 課程 課號 學期 大學 政大 清大 同學 老師 學 學點 修 選課 來說",
  "i we would can could want wanted hoping have been pick up please help learn study take try find course courses class classes school semester interested about",
].join(" ").split(" "));
const languageTerms = new Map([
  ["德文", "德語"], ["西班牙文", "西班牙語", "西文"], ["日文", "日語"], ["韓文", "韓語", "韓國語"],
  ["法文", "法語"], ["俄文", "俄語"], ["義大利文", "義大利語"], ["葡萄牙文", "葡萄牙語"],
  ["泰文", "泰語"], ["越南文", "越南語", "越語"], ["阿拉伯文", "阿拉伯語"], ["馬來文", "馬來語"],
].flatMap((aliases) => aliases.map((term) => [term, aliases] as const)));
const beginnerTerms = /(?:初學者|新手|從零開始|零基礎|沒有基礎|無基礎|入門|基礎課(?:程)?|\b(?:beginners?|intro(?:duction)? to|from scratch|no prior experience)\b)/gu;
const introductoryTitle = /(?:入門|導論|概論|初級|初階|基礎|\b(?:introduction|introductory|fundamentals|foundations|basic|basics|beginner|beginning|elementary)\b)/u;
const advancedTitle = /(?:進階|高階|高等|專題研究|\b(?:advanced|graduate seminar)\b)/u;

function beginnerScore(course: SearchCourse, titles: SearchField[], topicalTitle: boolean) {
  const level = course.level === "大學部" ? 2 : course.level === "研究所" ? -3 : 0;
  if (titles.some(({ normalized }) => advancedTitle.test(normalized))) return level - 5;
  return level + (topicalTitle && titles.some(({ normalized }) => introductoryTitle.test(normalized)) ? 7 : 0);
}

function titleSubject(title: string) {
  return title.replace(/^(?:an? )?(?:intro(?:duction)? (?:to|of)|(?:fundamentals|basics|foundations) of) /u, "")
    .replace(/(?:導論|概論|入門|基礎|初階)$/u, "").trim();
}

function inferSubjects<T extends SearchCourse>(subject: string, index: ReturnType<typeof indexRecommendationCourses<T>>) {
  if (!subject) return [];
  const titles = index.flatMap(({ fields }) => fields.filter(({ source }) => source === "課名").map(({ normalized }) => normalized));
  const matchesTitle = (term: string) => (languageTerms.get(term) ?? [term])
    .some((alias) => titles.some((title) => indexOfTerm(title, alias) >= 0));
  if (matchesTitle(subject)) return [subject];

  const phrases: { term: string; start: number; end: number }[] = [];
  let recentStarts: number[] = [];
  for (const { segment, index: start, isWordLike } of subjectSegmenter.segment(subject)) {
    if (!segment.trim()) continue;
    if (!isWordLike || requestWords.has(segment) || englishConnectors.test(segment)) {
      recentStarts = [];
      continue;
    }
    const end = start + segment.length;
    recentStarts.push(start);
    if (recentStarts.length > 5) recentStarts.shift();
    for (const start of recentStarts) {
      const term = subject.slice(start, end);
      if (term.length >= 2 && term.length <= 40) phrases.push({ term, start, end });
    }
  }

  phrases.sort((a, b) => b.term.length - a.term.length || a.start - b.start);
  const selected: typeof phrases = [];
  const checked = new Set<string>();
  for (const phrase of phrases) {
    if (checked.has(phrase.term) || selected.some(({ start, end }) => phrase.start < end && phrase.end > start)) continue;
    checked.add(phrase.term);
    if (!matchesTitle(phrase.term)) continue;
    selected.push(phrase);
    if (selected.length === 2) break;
  }
  return selected.map(({ term }) => term);
}

// Same ordering as localeCompare(..., "zh-Hant"), without building a collator per comparison.
const titleCollator = new Intl.Collator("zh-Hant");

export function recommendCourses<T extends SearchCourse>(
  input: string,
  index: ReturnType<typeof indexRecommendationCourses<T>>,
  offeringIds: readonly string[] = [],
) {
  const literalQuery = normalize(input);
  const query = courseSearchSubject(input);
  if (!query) return [];
  const code = query.replace(/[\s-]+/gu, "");
  const offeringMatches = new Set(offeringIds);
  const codeQuery = Boolean(normalizeNccuCourseCode(query) || /^[a-z]{1,6}\d{4,8}$/u.test(code));
  const intents = concepts.flatMap((concept) => {
    const term = concept.query.find((alias) => indexOfTerm(query, alias) >= 0) ?? concept.paraphrase?.exec(query)?.[0];
    return term ? [{ concept, term }] : [];
  });
  const queryWithoutDifficulty = query.replace(beginnerTerms, " ");
  const wantsBeginner = queryWithoutDifficulty !== query;
  const core = normalize(queryWithoutDifficulty.replace(queryFiller, " "));
  // Keep the full query available for literal matching without treating words
  // inside an already recognized topic as independent search terms.
  const remaining = intents.reduce((value, { term }) => {
    const at = indexOfTerm(value, term);
    return at < 0 ? value : `${value.slice(0, at)} ${value.slice(at + term.length)}`;
  }, queryWithoutDifficulty);
  const fragments = remaining.replace(queryFiller, " ").split(/[\s、，。；！？,;!?]|(?:以及|而且|還有|和|與)/gu)
    .filter((term) => !englishConnectors.test(term));
  const inferred = intents.length ? [] : inferSubjects(core, index);
  const aliases = [core, ...inferred].flatMap((term) => languageTerms.get(term) ?? []);
  const terms = [...new Set([query, core, ...inferred, ...aliases, ...(inferred.length ? [] : fragments)].map((term) => term.trim()))]
    .filter((term) => term.length >= 2).slice(0, 10);
  const ranked = index.flatMap(({ course, fields, slot, code: courseCode, pieces }) => {
    const isCode = courseCode === code || offeringMatches.has(course.id);
    if (isCode) return [{ course, score: 100, evidence: [{ source: "課號" as const, queryTerm: input, matchedTerm: code, excerpt: offeringMatches.has(course.id) ? input : course.code, related: false }] as Evidence[] }];
    if (codeQuery) return [];
    const mayContain = (term: string) => pieces.mayContain(slot, term);
    const matched = intents.flatMap((intent) => {
      const association = matchIntent(fields, intent, mayContain);
      return association ? [association] : [];
    });
    const literal = match(fields, terms, query, false, undefined, mayContain);
    if (!matched.length && !literal) return [];
    const evidence = matched.map((part) => part.evidence);
    if (literal && (!evidence.length || literal.score > Math.max(...matched.map((part) => part.score)))) evidence.push(literal.evidence);
    if (evidence.every(({ source }) => source !== "課程簡介" && source !== "課程目標／大綱")) {
      const syllabus = fields.filter(({ source }) => source === "課程簡介" || source === "課程目標／大綱");
      const sourceEvidence = match(syllabus, terms, query, false, undefined, mayContain)
        ?? intents.map((intent) => matchIntent(syllabus, intent, mayContain)).find(Boolean);
      if (sourceEvidence) evidence.push(sourceEvidence.evidence);
    }
    const titles = fields.filter(({ source }) => source === "課名");
    const exactTitle = titles.some(({ normalized }) => normalized === literalQuery || normalized === query || inferred.includes(normalized));
    const directTitleMatches = matched.filter(({ evidence }) => evidence.source === "課名" && !evidence.related);
    const topicalTitle = literal?.evidence.source === "課名" || directTitleMatches.length > 0;
    const focusedTitle = directTitleMatches.some(({ evidence }) => titles.some(({ normalized }) => titleSubject(normalized) === normalize(evidence.matchedTerm)));
    const introductoryLanguage = aliases.length > 0 && topicalTitle && titles.some(({ normalized }) => introductoryTitle.test(normalized));
    const score = matched.reduce((total, part) => total + part.score + 3, 0) + (literal?.score ?? 0)
      + (exactTitle ? 10 : focusedTitle ? 4 : 0) + (wantsBeginner ? beginnerScore(course, titles, topicalTitle) : introductoryLanguage ? 2 : 0);
    return [{ course, score, evidence }];
  });
  return ranked.sort((left, right) => right.score - left.score
    || titleCollator.compare(left.course.titleZh, right.course.titleZh) || left.course.id.localeCompare(right.course.id))
    .map(({ course, evidence }): CourseRecommendation => ({
      id: course.id, evidence: evidence.slice(0, 5), ...(course.syllabusUrl ? { syllabusUrl: course.syllabusUrl } : {}),
    }));
}
