import { NextResponse } from "next/server";
import seed from "../../../data/course-seed.json";
import { coursePageNumber, withCourseListDetails } from "../../../lib/course-list-item";
import { indexRecommendationCourses, recommendCourses } from "../../../lib/course-recommendations";
import { courseSearchSubject } from "../../../lib/course-search-query.mjs";
import { getNccuOfferingCourseIds } from "../../../lib/nccu-offerings";

let index: ReturnType<typeof buildIndex> | undefined;

function buildIndex() {
  const records = new Map(seed.records.map((record) => [record.course.id, record]));
  const entries = indexRecommendationCourses(seed.records.map(({ course, offerings }) => ({
    ...course,
    teacher: [...new Set(offerings.map(({ teacher }: { teacher?: string | null }) => teacher).filter(Boolean))].join("・"),
    language: offerings[0]?.language?.includes("英") ? "英文" : "中文",
  })));
  return { entries, records };
}

// Results depend only on the query, the filters and the course data bundled with this
// build, so they are remembered for repeat searches. Bound both entries and result rows.
const resultCache = new Map<string, ReturnType<typeof recommendCourses>>();
const MAX_CACHED_RESULTS = 50_000;
const MAX_CACHED_QUERIES = 500;
let cachedResults = 0;

function cachedRecommendations(key: string, compute: () => ReturnType<typeof recommendCourses>) {
  const hit = resultCache.get(key);
  if (hit) {
    resultCache.delete(key);
    resultCache.set(key, hit);
    return hit;
  }
  const results = compute();
  if (!results.length) return results;
  resultCache.set(key, results);
  cachedResults += results.length;
  for (const [oldest, value] of resultCache) {
    if (cachedResults <= MAX_CACHED_RESULTS && resultCache.size <= MAX_CACHED_QUERIES) break;
    resultCache.delete(oldest);
    cachedResults -= value.length;
  }
  return results;
}

export async function POST(request: Request) {
  const value = await request.json().catch(() => null);
  const body = value && typeof value === "object" ? value as Record<string, unknown> : {};
  const query = typeof body.query === "string" ? body.query.trim() : "";
  if (!query || query.length > 200) {
    return NextResponse.json({ error: "請輸入 1 至 200 字的課名、課號或學習需求。" }, { status: 400 });
  }
  const { entries, records } = index ??= buildIndex();
  const school = body.school === "NCCU" || body.school === "NTHU" ? body.school : undefined;
  const level = body.level === "大學部" || body.level === "研究所" ? body.level : undefined;
  const language = body.language === "中文" || body.language === "英文" ? body.language : undefined;
  const results = cachedRecommendations(JSON.stringify([query, school, level, language]), () => {
    const candidates = entries.filter(({ course }) => (!school || course.school === school)
      && (!level || course.level === level) && (!language || course.language === language));
    return recommendCourses(query, candidates, getNccuOfferingCourseIds(courseSearchSubject(query)));
  });
  const total = results.length;
  if (body.page == null && body.pageSize == null) {
    return NextResponse.json({ query, total, results: results.slice(0, 120) });
  }

  const pageSize = coursePageNumber(body.pageSize, 24, 500);
  const pages = Math.ceil(total / pageSize);
  const page = coursePageNumber(body.page, 1, Math.max(1, pages));
  const pageResults = results.slice((page - 1) * pageSize, page * pageSize);
  const courses = pageResults.flatMap(({ id }) => {
    const record = records.get(id);
    if (!record) return [];
    const { course, offerings: [offering] } = record;
    return [withCourseListDetails({
      id, code: course.code, titleZh: course.titleZh, titleEn: course.titleEn,
      department: course.department, credits: course.credits, level: course.level, prerequisites: course.prerequisites,
      school: course.school === "NCCU" ? "NCCU" : "NTHU",
      topics: JSON.stringify(course.topics),
      description: course.description?.slice(0, 600) ?? "",
      objectives: course.objectives?.slice(0, 600) ?? "",
      semester: offering?.semester,
      teacher: offering?.teacher,
      language: offering?.language,
      schedule: offering?.schedule,
      capacity: offering?.capacity,
    })];
  });
  return NextResponse.json({ query, total, results: pageResults, courses, pagination: { page, pageSize, total, pages } });
}
