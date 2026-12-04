import { NextResponse } from "next/server";
import seed from "../../../data/course-seed.json";
import { getCoursePrerequisites } from "../../../lib/course-detail-text";
import { indexRecommendationCourses, recommendCourses } from "../../../lib/course-recommendations";
import { getLatestNccuOfferingTerm, getNccuOfferingCodes, getNccuOfferingCourseIds } from "../../../lib/nccu-offerings";

let index: ReturnType<typeof buildIndex> | undefined;
let seedById: Map<string, (typeof seed.records)[number]> | undefined;

function numberParam(value: unknown, fallback: number, min: number, max: number) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? Math.min(max, Math.max(min, Math.floor(parsed))) : fallback;
}

function buildIndex() {
  seedById = new Map(seed.records.map((record) => [record.course.id, record]));
  return indexRecommendationCourses(seed.records.map(({ course, offerings }) => ({
    ...course,
    teacher: offerings[0]?.teacher ?? null,
    language: offerings[0]?.language?.includes("英") ? "英文" : "中文",
  })));
}

export async function POST(request: Request) {
  const value = await request.json().catch(() => null);
  const body = value && typeof value === "object" ? value as Record<string, unknown> : {};
  const query = typeof body.query === "string" ? body.query.trim() : "";
  if (!query || query.length > 200) {
    return NextResponse.json({ error: "請輸入 1 至 200 字的課名、課號或學習需求。" }, { status: 400 });
  }
  index ??= buildIndex();
  const school = body.school === "NCCU" || body.school === "NTHU" ? body.school : undefined;
  const level = body.level === "大學部" || body.level === "研究所" ? body.level : undefined;
  const language = body.language === "中文" || body.language === "英文" ? body.language : undefined;
  const page = numberParam(body.page, 1, 1, 10000);
  const pageSize = numberParam(body.pageSize, 24, 1, 500);
  const candidates = index.filter(({ course }) => (!school || course.school === school)
    && (!level || course.level === level) && (!language || course.language === language));
  const results = recommendCourses(query, candidates, getNccuOfferingCourseIds(query));
  const total = results.length;
  const pages = Math.ceil(total / pageSize);
  const slice = results.slice((page - 1) * pageSize, page * pageSize);
  const courses = slice.flatMap(({ id }) => {
    const record = seedById?.get(id);
    if (!record) return [];
    const { course, offerings } = record;
    const latest = offerings[0];
    const offeringCodes = getNccuOfferingCodes(id);
    return [{
      id: course.id,
      school: course.school,
      code: course.code,
      titleZh: course.titleZh,
      titleEn: course.titleEn,
      department: course.department,
      credits: course.credits,
      level: course.level,
      topics: JSON.stringify(course.topics),
      prerequisites: getCoursePrerequisites(id, course.prerequisites),
      description: course.description?.slice(0, 600) ?? "",
      objectives: course.objectives?.slice(0, 600) ?? "",
      semester: latest?.semester,
      teacher: latest?.teacher,
      language: latest?.language,
      schedule: latest?.schedule,
      capacity: latest?.capacity,
      ...(offeringCodes.length ? { offeringCodes, latestOfferingTerm: getLatestNccuOfferingTerm(id) } : {}),
    }];
  });
  return NextResponse.json({
    query,
    total,
    results: slice,
    courses,
    pagination: { page, pageSize, total, pages },
  });
}
