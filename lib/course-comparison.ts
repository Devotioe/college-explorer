type ComparisonCourse = { id: string; title: string; titleEn: string; level?: string; credits: number };

const sharedNccuOfferings = [{
  term: "115-1",
  sources: {
    "703064001": "https://newdoc.nccu.edu.tw/teaschm/1151/schmPrv.jsp-yy=115&smt=1&num=703064&gop=00&s=1.html",
    "791023001": "https://newdoc.nccu.edu.tw/teaschm/1151/schmPrv.jsp-yy=115&smt=1&num=791023&gop=00&s=1.html",
  } as Readonly<Record<string, string>>,
  schedule: "週三 13:10–16:00",
  assessment: "作業 40%、期中 30%、期末專題 30%",
}];

type OfferingIdentity = { school: string; code: string; latestOfferingTerm?: string };

export function getSharedCourseOffering(left: OfferingIdentity, right: OfferingIdentity) {
  if (left.school !== "NCCU" || right.school !== "NCCU" || left.code === right.code) return undefined;
  return sharedNccuOfferings.find(({ sources, term }) => left.latestOfferingTerm === term && right.latestOfferingTerm === term
    && Object.hasOwn(sources, left.code) && Object.hasOwn(sources, right.code));
}

function subjectTitle(title: string) {
  return title.normalize("NFKC").toLowerCase()
    .replace(/(?:計算機|電腦)(?=程式設計)/gu, "")
    .replace(/財報/gu, "財務報表")
    .replace(/(?:入門|導論|概論|初級|中級|高級|進階|基礎|專題|實務)/gu, "")
    .replace(/(?:[\s(]+[ivx]+\)?|\(?[一二三四五六七八九十1-9]\)?)$/iu, "")
    .replace(/[^\p{L}\p{N}]/gu, "");
}

const languageSubjects = [
  /德[文語]|\bgerman\b/iu, /法[文語]|\bfrench\b/iu, /(?:西班牙|西)[文語]|\bspanish\b/iu,
  /日[文語]|\bjapanese\b/iu, /韓[文語]|韓國語|\bkorean\b/iu, /俄[文語]|\brussian\b/iu,
  /英[文語]|\benglish\b/iu, /越[文語]|越南語|\bvietnamese\b/iu, /泰[文語]|\bthai\b/iu,
  /印尼[文語]|\bindonesian\b/iu, /阿拉伯[文語]|\barabic\b/iu, /土耳其[文語]|\bturkish\b/iu,
];

function languageSubject(course: ComparisonCourse) {
  return languageSubjects.findIndex((pattern) => pattern.test(`${course.title} ${course.titleEn}`));
}

function seriesNumber(title: string) {
  const suffix = title.normalize("NFKC").trim().match(/\(?([一二三四五六七八九1-9])\)?$/u)?.[1];
  return suffix ? Number(suffix) || "一二三四五六七八九".indexOf(suffix) + 1 : 0;
}

const genericWords = /^(?:a|an|of|the|to|in|and|for|with|on|i{1,3}|iv|v|introduction|introductory|advanced|basic|fundamentals?|principles?|seminar|practice|research|topics?|special|application|applications|analysis|design|methods?|studies|management|system|systems|course|project|independent|study|general|language|languages)$/u;

function englishSubject(title: string) {
  return new Set(title.normalize("NFKC").toLowerCase().match(/[a-z]+/g)?.filter((word) => !genericWords.test(word)));
}

function longestSharedPhrase(left: string, right: string) {
  const shortest = left.length <= right.length ? left : right;
  const longest = left.length <= right.length ? right : left;
  for (let length = shortest.length; length >= 3; length--) {
    for (let start = 0; start <= shortest.length - length; start++) {
      if (longest.includes(shortest.slice(start, start + length))) return length;
    }
  }
  return 0;
}

export function rankComparisonCourses<T extends ComparisonCourse>(target: T, catalog: readonly T[]) {
  const subject = subjectTitle(target.title);
  const english = englishSubject(target.titleEn);
  const language = languageSubject(target);
  const number = seriesNumber(target.title);
  return catalog.flatMap((course) => {
    if (course.id === target.id) return [];
    const candidateLanguage = languageSubject(course);
    if (language >= 0 && candidateLanguage >= 0 && language !== candidateLanguage) return [];
    const candidate = subjectTitle(course.title);
    const phrase = longestSharedPhrase(subject, candidate);
    const coverage = phrase ? phrase / Math.max(subject.length, candidate.length) : 0;
    const words = englishSubject(course.titleEn);
    const commonWords = [...words].filter((word) => english.has(word)).length;
    const englishCoverage = commonWords ? commonWords / Math.max(english.size, words.size) : 0;
    const exactSubject = subject.length >= 2 && subject === candidate && !/^(?:研究|實習|討論|書報討論|獨立研究)$/u.test(subject);
    const matchingPhrase = phrase >= 3 && (coverage >= .72 || phrase >= 4 && coverage >= .46 && englishCoverage >= 2 / 3);
    const matchingEnglish = englishCoverage === 1 && commonWords >= 2;
    const matchingProgramming = english.has("programming") && words.has("programming") && english.size === 1 && words.size === 1;
    if (!exactSubject && !matchingPhrase && !matchingEnglish && !matchingProgramming) return [];
    const score = (exactSubject ? 100 : 0) + (number && number === seriesNumber(course.title) ? 12 : 0) + coverage * 50 + englishCoverage * 25
      + (course.level === target.level ? 8 : 0) + (course.credits === target.credits ? 3 : 0);
    return [{ course, score }];
  }).sort((a, b) => b.score - a.score || a.course.title.localeCompare(b.course.title, "zh-TW"))
    .map(({ course }) => course);
}
