import { normalizeNccuCourseCode } from "./nccu-course-code.mjs";

// Query aliases describe an intent. Course aliases may also identify a skill
// that supports that intent, even when the intended project is not mentioned.
type Concept = { topic: string; query: readonly string[]; related: readonly string[]; paraphrase?: RegExp };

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
  { topic: "金融與投資", query: ["理財", "投資", "金融", "finance", "investment"], related: ["財務管理", "資產定價", "金融市場", "投資組合"] },
];

type SearchCourse = {
  id: string; code: string; titleZh: string; titleEn: string; department: string;
  topics: string[]; teacher?: string | null; description?: string | null; objectives?: string | null; syllabusUrl?: string | null; school: string; level?: string;
};
type Source = "課名" | "課號" | "授課教師" | "開課單位" | "課程標籤" | "課程簡介" | "課程目標／大綱";
type SearchField = { source: Source; value: string; normalized: string; weight: number };
type Evidence = { topic?: string; queryTerm: string; matchedTerm: string; source: Source; excerpt: string; related: boolean };
export type CourseRecommendation = { id: string; evidence: Evidence[]; syllabusUrl?: string };

function normalize(value: string) {
  return value.normalize("NFKC").toLowerCase().replace(/\s+/gu, " ").trim();
}

function indexOfTerm(text: string, term: string): number {
  const wholeWord = /^[a-z\d ]+$/u.test(term);
  let at = text.indexOf(term);
  while (at >= 0) {
    if (!wholeWord || !(/[a-z0-9]/u.test(text[at - 1] ?? "") || /[a-z0-9]/u.test(text[at + term.length] ?? ""))) return at;
    at = text.indexOf(term, at + term.length);
  }
  return -1;
}

export function indexRecommendationCourses<T extends SearchCourse>(courses: readonly T[]) {
  return courses.map((course) => {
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
    return { course, fields };
  });
}

function matchEvidence(field: SearchField, term: string, at: number, queryTerm: string, related: boolean, topic?: string): Evidence {
  const start = Math.max(0, at - 28);
  const end = Math.min(field.value.length, at + term.length + 58);
  return {
    topic, queryTerm, matchedTerm: field.value.slice(at, at + term.length), source: field.source, related,
    excerpt: `${start ? "…" : ""}${field.value.slice(start, end)}${end < field.value.length ? "…" : ""}`,
  };
}

function match(fields: SearchField[], terms: readonly string[], queryTerm: string, related: boolean, topic?: string) {
  for (const field of fields) {
    for (const term of terms) {
      const at = field.source === "課程標籤" ? (field.normalized === term ? 0 : -1) : indexOfTerm(field.normalized, term);
      if (at >= 0) return {
        score: field.weight * (related ? 0.55 : 1),
        evidence: matchEvidence(field, term, at, queryTerm, related, topic),
      };
    }
  }
}

function matchIntent(fields: SearchField[], { concept, term }: { concept: Concept; term: string }) {
  return match(fields, concept.query, term, false, concept.topic) ?? match(fields, concept.related, term, true, concept.topic);
}

const queryFiller = /(?:請推薦|可以推薦|有沒有|我想要?|希望可以|希望|請問|想找|想學|想做|相關的?|的課程?|課程|大學部|研究所|英文授課|英語授課|中文授課|清大|政大)|\b(?:i want to|learn|courses? about|courses? on)\b/gu;
const englishConnectors = /^(?:and|for|from|in|of|on|or|the|to|with)$/u;
const beginnerTerms = /(?:初學者|新手|從零開始|零基礎|沒有基礎|無基礎|入門|基礎課(?:程)?|\b(?:beginners?|intro(?:duction)? to|from scratch|no prior experience)\b)/gu;
const introductoryTitle = /(?:入門|導論|概論|初階|基礎|\b(?:introduction|introductory|fundamentals|foundations|basics|beginner)\b)/u;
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

export function recommendCourses<T extends SearchCourse>(
  input: string,
  index: ReturnType<typeof indexRecommendationCourses<T>>,
  offeringIds: readonly string[] = [],
) {
  const query = normalize(input);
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
  const terms = [...new Set([query, core, ...fragments].map((term) => term.trim()))]
    .filter((term) => term.length >= 2).slice(0, 10);
  const ranked = index.flatMap(({ course, fields }) => {
    const isCode = normalize(course.code).replace(/[\s-]+/gu, "") === code || offeringMatches.has(course.id);
    if (isCode) return [{ course, score: 100, evidence: [{ source: "課號" as const, queryTerm: input, matchedTerm: code, excerpt: offeringMatches.has(course.id) ? input : course.code, related: false }] as Evidence[] }];
    if (codeQuery) return [];
    const matched = intents.flatMap((intent) => {
      const association = matchIntent(fields, intent);
      return association ? [association] : [];
    });
    const literal = match(fields, terms, query, false);
    if (!matched.length && !literal) return [];
    const evidence = matched.map((part) => part.evidence);
    if (literal && (!evidence.length || literal.score > Math.max(...matched.map((part) => part.score)))) evidence.push(literal.evidence);
    if (evidence.every(({ source }) => source !== "課程簡介" && source !== "課程目標／大綱")) {
      const syllabus = fields.filter(({ source }) => source === "課程簡介" || source === "課程目標／大綱");
      const sourceEvidence = match(syllabus, terms, query, false) ?? intents.map((intent) => matchIntent(syllabus, intent)).find(Boolean);
      if (sourceEvidence) evidence.push(sourceEvidence.evidence);
    }
    const titles = fields.filter(({ source }) => source === "課名");
    const exactTitle = titles.some(({ normalized }) => normalized === query);
    const directTitleMatches = matched.filter(({ evidence }) => evidence.source === "課名" && !evidence.related);
    const topicalTitle = literal?.evidence.source === "課名" || directTitleMatches.length > 0;
    const focusedTitle = directTitleMatches.some(({ evidence }) => titles.some(({ normalized }) => titleSubject(normalized) === normalize(evidence.matchedTerm)));
    const score = matched.reduce((total, part) => total + part.score + 3, 0) + (literal?.score ?? 0)
      + (exactTitle ? 10 : focusedTitle ? 4 : 0) + (wantsBeginner ? beginnerScore(course, titles, topicalTitle) : 0);
    return [{ course, score, evidence }];
  });
  return ranked.sort((left, right) => right.score - left.score
    || left.course.titleZh.localeCompare(right.course.titleZh, "zh-Hant") || left.course.id.localeCompare(right.course.id))
    .map(({ course, evidence }): CourseRecommendation => ({
      id: course.id, evidence: evidence.slice(0, 5), ...(course.syllabusUrl ? { syllabusUrl: course.syllabusUrl } : {}),
    }));
}
