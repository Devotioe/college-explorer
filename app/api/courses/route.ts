import { env } from "cloudflare:workers";
import { NextResponse } from "next/server";
import { coursePageNumber, withCourseListDetails, type CourseListItem } from "../../../lib/course-list-item";
import { courseSearchSubject, normalizeCourseSearch } from "../../../lib/course-search-query.mjs";
import { getNccuOfferingCourseIds } from "../../../lib/nccu-offerings";

function contains(value: string) {
  return `%${value.replace(/[!%_]/gu, "!$&")}%`;
}

export async function GET(request: Request) {
  if (!env.DB) return NextResponse.json({ error: "D1 尚未連線" }, { status: 503 });
  const url = new URL(request.url);
  const pageSize = coursePageNumber(url.searchParams.get("pageSize"), 60, 500);
  const rawQuery = url.searchParams.get("q") ?? "";
  const query = courseSearchSubject(rawQuery) || normalizeCourseSearch(rawQuery);
  const school = url.searchParams.get("school")?.trim() ?? "";
  const level = url.searchParams.get("level")?.trim() ?? "";
  const language = url.searchParams.get("language")?.trim() ?? "";
  const clauses: string[] = [];
  const bindings: unknown[] = [];
  const exactCourseIds = getNccuOfferingCourseIds(query);
  const tokens = exactCourseIds.length ? [query] : query.split(/\s+/u).filter(Boolean).slice(0, 6);
  const textColumns = ["c.title_zh", "c.title_en", "c.code", "c.department", "c.topics",
    "coalesce(o.teacher, '')", "coalesce(c.description, '')", "coalesce(c.objectives, '')"];
  for (const token of tokens) {
    const offeringCourseIds = token === query ? exactCourseIds : getNccuOfferingCourseIds(token);
    const offeringMatches = offeringCourseIds.length ? ` OR c.id IN (${offeringCourseIds.map(() => "?").join(",")})` : "";
    clauses.push(`(${textColumns.map((column) => `lower(${column}) LIKE ? ESCAPE '!'`).join(" OR ")}${offeringMatches})`);
    const like = contains(token);
    bindings.push(...textColumns.map(() => like), ...offeringCourseIds);
  }
  if (school) { clauses.push("c.school = ?"); bindings.push(school); }
  if (level) { clauses.push("c.level = ?"); bindings.push(level); }
  if (language === "英文") clauses.push("coalesce(o.language, '') LIKE '%英%'");
  else if (language === "中文") clauses.push("coalesce(o.language, '') NOT LIKE '%英%'");
  else if (language) { clauses.push("o.language = ?"); bindings.push(language); }
  const where = clauses.length ? `WHERE ${clauses.join(" AND ")}` : "";
  const baseJoin = `FROM courses c LEFT JOIN course_offerings o ON o.id = (SELECT id FROM course_offerings x WHERE x.course_id = c.id ORDER BY x.semester DESC, x.id LIMIT 1)`;
  const countFrom = tokens.length || language ? baseJoin : "FROM courses c";
  const countRow = await env.DB.prepare(`SELECT count(*) AS total ${countFrom} ${where}`).bind(...bindings).first<{ total: number }>();
  const total = Number(countRow?.total ?? 0);
  const pages = Math.ceil(total / pageSize);
  const page = coursePageNumber(url.searchParams.get("page"), 1, Math.max(1, pages));
  const defaultOrder = "c.school, c.code, c.id";
  const exactOffering = exactCourseIds.length ? ` OR c.id IN (${exactCourseIds.map(() => "?").join(",")})` : "";
  const order = tokens.length
    ? `CASE
        WHEN lower(c.code) = ? OR lower(c.title_zh) = ? OR lower(c.title_en) = ?${exactOffering} THEN 0
        WHEN lower(c.title_zh) LIKE ? ESCAPE '!' OR lower(c.title_en) LIKE ? ESCAPE '!' THEN 1
        WHEN lower(coalesce(o.teacher, '')) LIKE ? ESCAPE '!' THEN 2
        ELSE 3
      END, ${defaultOrder}`
    : defaultOrder;
  const orderBindings = tokens.length
    ? [query, query, query, ...exactCourseIds, contains(tokens[0]), contains(tokens[0]), contains(tokens[0])]
    : [];
  const rows = await env.DB.prepare(`
    SELECT c.id, c.school, c.code, c.title_zh AS titleZh, c.title_en AS titleEn,
      c.department, c.credits, c.level, c.topics, c.prerequisites,
      substr(coalesce(c.description, ''), 1, 600) AS description,
      substr(coalesce(c.objectives, ''), 1, 600) AS objectives,
      o.semester, o.teacher,
      o.language, o.schedule, o.capacity
    ${baseJoin} ${where}
    ORDER BY ${order}
    LIMIT ? OFFSET ?
  `).bind(...bindings, ...orderBindings, pageSize, (page - 1) * pageSize).all<CourseListItem>();
  return NextResponse.json({
    courses: rows.results.map(withCourseListDetails),
    pagination: { page, pageSize, total, pages },
  });
}
