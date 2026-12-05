import { readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { buildCourseMapContinuations } from "../lib/course-map.ts";

const catalog = JSON.parse(readFileSync(new URL("../data/course-seed.json", import.meta.url), "utf8")).records
  .map(({ course }) => ({ ...course, title: course.titleZh || course.titleEn }))
  .sort((a, b) => a.school.localeCompare(b.school) || a.id.localeCompare(b.id));

const segmenter = new Intl.Segmenter("zh-Hant", { granularity: "word" });
const wordPattern = /^(?:[a-z][a-z\d]{2,}|\p{Script=Han}{2,}|[\p{Script=Hangul}\p{Script=Hiragana}\p{Script=Katakana}]{2,})$/u;
const han = /^\p{Script=Han}+$/u;
const administrative = /(?:加簽|加選|退選|加退選|補選|志願序|務必收信|在此時段|時段無法|第一堂|上課時間|課程名額|開課班級|開放大[一二三四]|教室|授課老師|聯絡方式|辦公室|評分標準|學術倫理|請到|實體考試|主導課程|技術學分|星期[一二三四五六日]|https?:\/\/|@\S+\.|\boffice hours\b|\bclass schedule\b|\badd.drop\b|\bemail\b)/iu;
const generic = /^(?:(?:學士|碩士|博士)?論文(?:研究|指導)?|(?:專題)?書報討論|(?:進階)?專題(?:研究|討論|演講|研討)|(?:校外)?實習|學術議題研討)$/u;
const curricularSuffixes = new Set("學習 管理 分析 設計 研究 發展 理論 工程 系統 科學 應用 learning management analysis design development theory engineering systems science applications".split(" "));
const broadWords = new Set("結構 技術 科技 資訊 專業 發展 關係 國際 歷史 當代 理論 作品 表現 方式 過程 線上 形成 structures structure technical financial technology technologies introduction environment research systematic understanding reading culture assignment experiments studies methods difference modern available approaches including international development general materials between significant dynamics particular".split(" "));
const stop = new Set(`課程 學生 學習 目標 教學 本課程 本課 內容 包括 涵蓋 重點 介紹 理解 了解 認識 透過 運用 相關 基本 基礎 概論 導論 入門 進階 應用 理論 實務 實作 討論 研究 方法 問題 議題 能力 概念 分析 專題 訓練 發展 各種 不同 提升 實際 課堂 老師 經驗 參考 資料 本學期 學期 報告 評量 考試 練習 分組 作業 期末 期中 附件 連結 說明 大綱 請見 請參閱 專業 必修 選修 課名 推薦 課表 學分 文獻 領域 中心 學系 大學 臺灣 台灣 清華 政治大學 此課 本門 閱讀 講授 提供 建立 掌握 熟悉 學會 導讀 課堂 學術 專論 論文 書報 討論 實習 見習 文化 社會 管理 設計 系統 工程 科學 方式 主要 進行 觀點 之間 以及 為主 部分 應用於 course courses class students student learning will would can using used use the and with this that for from have has how into each which their they them also more such some any are was were may must your you our all about overview introduction foundations fundamentals basic introductory intermediate advanced topics theory concepts applications practice discussion seminar special project research methods analysis studies study problems problems cases issues term semester weekly week syllabus please see refer during assigned assignments grade grading exam final midterm report provide understand develop knowledge skills different various university taiwan national nccu nthu corresponding materials teaching workshop tutorial training`.split(/\s+/u));

const normalize = (text = "") => text.normalize("NFKC").toLowerCase().trim();
const titleKey = (text) => normalize(text).replace(/[\s\p{P}\p{S}]/gu, "");
const stages = ["一", "二", "三", "四", "五", "六"];
const romanStages = ["i", "ii", "iii", "iv", "v", "vi"];

function syllabusText(text) {
  return (text ?? "").slice(0, 4500).split(/[\r\n。！？]+/u).filter((line) => !administrative.test(line)).join("｜");
}

function titleStage(title) {
  const text = normalize(title);
  const match = /^(.+?)(?:\(([一二三四五六1-6]|i{1,3}|iv|vi?)\)|\s+(i{1,3}|iv|vi?|[1-6])|([一二三四五六]))$/u.exec(text);
  if (!match) {
    const prefix = /^(初級|中級|高級)(.+)$/u.exec(text);
    return prefix ? { subject: titleKey(prefix[2]), stage: ["初級", "中級", "高級"].indexOf(prefix[1]) + 1 }
      : { subject: titleKey(title), stage: 0 };
  }
  const suffix = match[2] ?? match[3] ?? match[4];
  const stage = Number(suffix) || (stages.includes(suffix) ? stages.indexOf(suffix) + 1 : romanStages.indexOf(suffix) + 1);
  return { subject: titleKey(match[1]), stage };
}

function difficulty(title) {
  if (/高級|進階|高等|特論|\badvanced\b/iu.test(title)) return 3;
  if (/中級|\bintermediate\b/iu.test(title)) return 2;
  if (/入門|導論|概論|初級|初階|\b(?:introduction|introductory|fundamentals|basics|beginner)\b/iu.test(title)) return 1;
  return 0;
}

function subjectTerms(labels) {
  return [...new Set(labels.flatMap((title) => {
    const label = normalize(title);
    const stripped = label.replace(/^(?:初級|中級|高級|進階|高等|基礎|普通|(?:an? )?introduction to )/u, "")
      .replace(/(?:概論|導論|入門|專題研究|應用|分析|\s+applications|\s+analysis)$/u, "").trim();
    return [label, stripped].filter((term) => !stop.has(term) && !broadWords.has(term) && !generic.test(term)
      && (han.test(term) ? term.length >= 3 : term.includes(" ") && term.length >= 10));
  }))];
}

function openUnit(course) {
  const code = normalize(course.code).replace(/\s+/gu, "");
  if (course.school === "NTHU") {
    const prefix = /^[a-z]+(?=\d)/u.exec(code)?.[0];
    return ["ge", "gec"].includes(prefix) ? "" : prefix;
  }
  const label = course.department.match(/^(.+?)(?:學系|系|碩|博|[一二三四](?=[甲乙丙丁戊一二三四]|$))/u)?.[1];
  return label ?? (/^[1-8]\d{8}$/u.test(code) ? code.slice(0, 3) : "");
}

function terms(text) {
  const result = new Set();
  let previous = "";
  for (const { segment, isWordLike } of segmenter.segment(normalize(text))) {
    if (!segment.trim()) continue;
    if (!isWordLike || !wordPattern.test(segment)) {
      previous = "";
      continue;
    }
    if (!stop.has(segment)) result.add(segment);
    if (previous && han.test(previous) === han.test(segment) && !stop.has(previous)
      && (!stop.has(segment) || curricularSuffixes.has(segment))) {
      result.add(`${previous}${han.test(segment) ? "" : " "}${segment}`);
    }
    previous = segment;
  }
  return result;
}

const courses = catalog.map((course) => {
  const labels = [course.titleZh, course.titleEn].filter(Boolean);
  const titleTerms = terms(labels.join("｜"));
  const body = normalize([syllabusText(course.description), syllabusText(course.objectives)].join("｜"));
  const bodyTerms = terms(body);
  const courseStages = labels.map(titleStage);
  return {
    course, unit: openUnit(course), labels: labels.map(titleKey), stages: courseStages, titleTerms,
    body, subjectTerms: subjectTerms(labels),
    difficulty: difficulty(labels.join("｜")), generic: generic.test(courseStages[0].subject),
    vocabulary: new Set([...titleTerms, ...bodyTerms]),
  };
});

const frequency = new Map();
for (const { vocabulary } of courses) {
  for (const term of vocabulary) frequency.set(term, (frequency.get(term) ?? 0) + 1);
}

const postings = new Map();
for (const [index, record] of courses.entries()) {
  const weighted = [...record.vocabulary].flatMap((term) => {
    const count = frequency.get(term);
    if (count < 2 || count > courses.length * .09) return [];
    const title = record.titleTerms.has(term);
    const distinctiveness = Math.log((courses.length + 1) / (count + 1));
    return [{ term, title, weight: distinctiveness * (title ? 3.5 : 1) }];
  }).sort((a, b) => b.weight - a.weight || a.term.localeCompare(b.term, "en")).slice(0, 90);
  const length = Math.hypot(...weighted.map(({ weight }) => weight));
  record.features = weighted.map(({ weight, ...feature }) => ({ ...feature, weight: weight / length }));
  for (const feature of record.features) {
    const entries = postings.get(feature.term) ?? [];
    if (!entries.length) postings.set(feature.term, entries);
    entries.push({ index, weight: feature.weight, title: feature.title });
  }
}

function nextStage(source, candidate) {
  if (!source.unit || source.unit !== candidate.unit || source.course.school !== candidate.course.school) return false;
  return source.stages.some((left) => left.stage && candidate.stages.some((right) => left.subject === right.subject && right.stage === left.stage + 1));
}

function earlierStage(source, candidate) {
  return source.stages.some((left) => left.stage && candidate.stages.some((right) => left.subject === right.subject && right.stage > 0 && right.stage < left.stage));
}

function alreadyKnown(course, candidate) {
  return course.id === candidate.id || known.get(course.id).has(candidate.id) || official.get(candidate.id).has(course.id);
}

function qualified(source, candidate) {
  if (alreadyKnown(source.course, candidate.course) || candidate.course.level !== source.course.level) return false;
  if (candidate.difficulty > 0 && candidate.difficulty < source.difficulty) return false;
  if (source.labels.some((label) => candidate.labels.includes(label)) || earlierStage(source, candidate)) return false;
  // Same six-digit NCCU subject with another section is the same catalog course.
  const code = source.course.code;
  return source.course.school !== "NCCU" || candidate.course.school !== "NCCU" || !/^[a-z\d]{9}$/iu.test(code)
    || code.slice(0, 6) !== candidate.course.code.slice(0, 6);
}

const known = new Map();
const official = new Map();
for (const course of catalog) {
  const existing = buildCourseMapContinuations(course, catalog);
  known.set(course.id, new Set(existing.map(({ course }) => course.id)));
  official.set(course.id, new Set(existing.filter(({ relation }) => relation === "official").map(({ course }) => course.id)));
}

function overlap(source, sourceIndex) {
  const matches = new Map();
  for (const feature of source.features) {
    for (const other of postings.get(feature.term)) {
      if (other.index === sourceIndex) continue;
      const match = matches.get(other.index) ?? { score: 0, evidence: [] };
      const weight = feature.weight * other.weight;
      match.score += weight;
      match.evidence.push({ term: feature.term, weight, titles: Number(feature.title) + Number(other.title) });
      matches.set(other.index, match);
    }
  }
  return matches;
}

function evidenceTerms(evidence) {
  const ranked = [...evidence].sort((a, b) => b.titles - a.titles || Number(specific(b.term)) - Number(specific(a.term))
    || b.weight - a.weight || b.term.length - a.term.length);
  const displayed = [];
  for (const { term } of ranked) {
    if (displayed.length && !specific(term)) continue;
    if (displayed.some((previous) => previous.includes(term) || term.includes(previous))) continue;
    displayed.push(term);
    if (displayed.length === 2) break;
  }
  return displayed;
}

function specific(term) {
  if (broadWords.has(term) || administrative.test(term)) return false;
  const phrase = term.includes(" ") || (han.test(term) && term.length >= 3);
  return phrase ? frequency.get(term) <= courses.length * .04
    : !han.test(term) && term.length >= 6 && frequency.get(term) <= courses.length * .008;
}

function corroboratedTerms(evidence) {
  const relevant = evidence.filter(({ term }) => !broadWords.has(term) && !administrative.test(term)
    && (frequency.get(term) <= courses.length * .025));
  const ranked = relevant.sort((a, b) => b.titles - a.titles || b.weight - a.weight);
  const first = ranked.find(({ titles }) => titles > 0)?.term;
  const second = ranked.find(({ term }) => first && !term.includes(first) && !first.includes(term))?.term;
  return first && second ? [first, second] : [];
}

function findSubjectMentions(source) {
  if (source.generic || !source.subjectTerms.length) return [];
  const matches = [];
  for (const candidate of courses) {
    if (candidate.generic || !qualified(source, candidate)) continue;
    const title = candidate.subjectTerms.join("｜");
    const term = source.subjectTerms.find((term) => title.includes(term) || candidate.body.includes(term));
    if (!term) continue;
    const sameSchool = source.course.school === candidate.course.school;
    const sameUnit = sameSchool && source.unit && source.unit === candidate.unit;
    const titleMatch = title.includes(term);
    // A mention in a long syllabus is useful when the courses share a teaching unit,
    // or when the full title was mentioned rather than just a broader subject.
    if (!titleMatch && !sameUnit && !source.labels.includes(titleKey(term))) continue;
    const score = (titleMatch ? .2 : 0) + (sameUnit ? .1 : 0) + (sameSchool ? .025 : 0)
      + (candidate.course.school === "NCCU" ? .04 : 0);
    matches.push({ candidate, score, link: [candidate.course.id, "topic", term] });
  }
  return matches;
}

function rankExtensions(source, index) {
  const matches = overlap(source, index);
  const ranked = [];
  const withinUnit = [];
  // The title series is also usable for records whose syllabi are missing.
  for (const [candidateIndex, candidate] of courses.entries()) {
    const match = matches.get(candidateIndex);
    const sequence = nextStage(source, candidate);
    if ((!sequence && !match) || !qualified(source, candidate)) continue;
    if (sequence) {
      ranked.push({ candidate, score: 2, link: [candidate.course.id, "sequence"] });
      continue;
    }
    if (source.generic || candidate.generic) continue;
    const sameSchool = source.course.school === candidate.course.school;
    const sameUnit = Boolean(sameSchool && source.unit && source.unit === candidate.unit);
    const titleMatches = match.evidence.filter(({ titles }) => titles > 0);
    const sharedTitle = titleMatches.some(({ titles, term }) => titles === 2 && specific(term));
    const specificTitle = titleMatches.some(({ term }) => specific(term));
    const namedSubject = titleMatches.find(({ term }) => source.labels.includes(titleKey(term))
      && !stop.has(term) && frequency.get(term) <= courses.length * .02);
    const strongContent = match.evidence.filter(({ term }) => specific(term)).length >= 4 && match.score >= (sameUnit ? .16 : .24);
    if ((!sharedTitle && !specificTitle && !strongContent && !namedSubject) || match.score < (namedSubject ? .055 : .075)) {
      if (sameUnit && match.score >= .095) {
        const evidence = corroboratedTerms(match.evidence);
        if (evidence.length) withinUnit.push({ candidate, score: match.score, link: [candidate.course.id, "topic", ...evidence] });
      }
      continue;
    }
    const evidence = namedSubject ? [namedSubject.term] : evidenceTerms(match.evidence);
    if (!namedSubject && !evidence.some(specific)) continue;
    const score = match.score + (sharedTitle ? .12 : 0) + (sameUnit ? .09 : 0) + (sameSchool ? .025 : 0)
      - (candidate.difficulty === 1 && source.difficulty !== 1 ? .06 : 0)
      + (candidate.course.school === "NCCU" ? .04 : 0);
    ranked.push({ candidate, score, link: [candidate.course.id, "topic", ...evidence] });
  }
  if (!ranked.length) ranked.push(...findSubjectMentions(source), ...withinUnit);
  ranked.sort((a, b) => b.score - a.score || a.candidate.course.school.localeCompare(b.candidate.course.school)
    || a.candidate.course.id.localeCompare(b.candidate.course.id));
  const dedup = new Set(catalog.filter(({ id }) => known.get(source.course.id).has(id)).map(({ title }) => titleKey(title)));
  return ranked.filter(({ candidate }) => {
    const title = titleKey(candidate.course.title);
    if (dedup.has(title)) return false;
    dedup.add(title);
    return true;
  }).slice(0, 5).map(({ link }) => link);
}

const recommendations = {};
const coverage = {};
for (const [index, source] of courses.entries()) {
  const { id, school } = source.course;
  const links = rankExtensions(source, index);
  if (links.length) recommendations[id] = links;
  const stats = coverage[school] ??= { courses: 0, official: 0, extensions: 0, covered: 0 };
  stats.courses += 1;
  stats.official += Number(official.get(id).size > 0);
  stats.extensions += Number(links.length > 0 || known.get(id).size > official.get(id).size);
  stats.covered += Number(links.length > 0 || known.get(id).size > 0);
}
const output = new URL("../data/course-continuations.json", import.meta.url);
const temporary = new URL(`course-continuations.${process.pid}.tmp`, output);
const lines = Object.entries(recommendations).map(([id, links]) => `  ${JSON.stringify(id)}: ${JSON.stringify(links)}`);
try {
  writeFileSync(temporary, `{\n${lines.join(",\n")}\n}\n`);
  renameSync(temporary, output);
} finally {
  rmSync(temporary, { force: true });
}
console.log(JSON.stringify(coverage, null, 2));
