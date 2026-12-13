import { env } from "cloudflare:workers";
import { NextResponse } from "next/server";
import { coursePageNumber, withCourseListDetails, type CourseListItem } from "../../../lib/course-list-item";
import { courseSearchSubject, normalizeCourseSearch } from "../../../lib/course-search-query.mjs";
import { getNccuOfferingCourseIds } from "../../../lib/nccu-offerings";
import { cachedCatalogResponse } from "../../../lib/catalog-response-cache";

function contains(value: string) {
  return `%${value.replace(/[!%_]/gu, "!$&")}%`;
}

export async function GET(request: Request) {
  if (!env.DB) return NextResponse.json({ error: "D1 尚未連線" }, { status: 503 });
  const url = new URL(request.url);
  return cachedCatalogResponse(env.DB, `list${url.search}`, () => listCourses(url));
}

async function listCourses(url: URL) {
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
    // D1 的 LIKE 本身就不分英文大小寫，而 SQLite 的 lower() 也只處理英文字母，所以不用先 lower() 整欄（長的課程描述很花時間），結果一樣。
    clauses.push(`(${textColumns.map((column) => `${column} LIKE ? ESCAPE '!'`).join(" OR ")}${offeringMatches})`);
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
  const countTotal = async () => Number((await env.DB!.prepare(`SELECT count(*) AS total ${countFrom} ${where}`).bind(...bindings).first<{ total: number }>())?.total ?? 0);
  const requestedPage = coursePageNumber(url.searchParams.get("page"), 1, 1_000_000);
  const defaultOrder = "c.school, c.code, c.id";
  const exactOffering = exactCourseIds.length ? ` OR c.id IN (${exactCourseIds.map(() => "?").join(",")})` : "";
  const rank = tokens.length
    ? `CASE
        WHEN lower(c.code) = ? OR lower(c.title_zh) = ? OR lower(c.title_en) = ?${exactOffering} THEN 0
        WHEN lower(c.title_zh) LIKE ? ESCAPE '!' OR lower(c.title_en) LIKE ? ESCAPE '!' THEN 1
        WHEN lower(coalesce(o.teacher, '')) LIKE ? ESCAPE '!' THEN 2
        ELSE 3
      END`
    : "0";
  const rankBindings = tokens.length
    ? [query, query, query, ...exactCourseIds, contains(tokens[0]), contains(tokens[0]), contains(tokens[0])]
    : [];
  // 先只用 id 和排序欄位找出這一頁的課程（有關鍵字或語言條件時，總數用 count(*) OVER () 一起算），
  // 再只替這一頁的課程讀取完整欄位和最新開課資料，不用替所有符合的課程都截取描述再排序。
  // 排序方式（關鍵字相關度，再依學校、課號、id）和結果都跟原本一樣。
  const withTotal = tokens.length > 0 || Boolean(language);
  const pageIds = withTotal
    ? `SELECT c.id AS pid, ${rank} AS prank, c.school AS pschool, c.code AS pcode, count(*) OVER () AS matchTotal
      ${baseJoin} ${where} ORDER BY prank, ${defaultOrder} LIMIT ? OFFSET ?`
    : `SELECT c.id AS pid, 0 AS prank, c.school AS pschool, c.code AS pcode FROM courses c ${where} ORDER BY ${defaultOrder} LIMIT ? OFFSET ?`;
  const pageQuery = (page: number) => env.DB!.prepare(`
    SELECT c.id, c.school, c.code, c.title_zh AS titleZh, c.title_en AS titleEn,
      c.department, c.credits, c.level, c.topics, c.prerequisites,
      substr(coalesce(c.description, ''), 1, 600) AS description,
      substr(coalesce(c.objectives, ''), 1, 600) AS objectives,
      o.semester, o.teacher,
      o.language, o.schedule, o.capacity${withTotal ? ",\n      p.matchTotal" : ""}
    FROM (${pageIds}) p
    JOIN courses c ON c.id = p.pid
    LEFT JOIN course_offerings o ON o.id = (SELECT id FROM course_offerings x WHERE x.course_id = c.id ORDER BY x.semester DESC, x.id LIMIT 1)
    ORDER BY p.prank, p.pschool, p.pcode, p.pid
  `).bind(...rankBindings, ...bindings, pageSize, (page - 1) * pageSize).all<CourseListItem & { matchTotal?: number }>();
  let total: number;
  let rows: Awaited<ReturnType<typeof pageQuery>> | undefined;
  if (withTotal) {
    rows = await pageQuery(requestedPage);
    if (rows.results.length) total = Number(rows.results[0].matchTotal ?? 0);
    else total = requestedPage === 1 ? 0 : await countTotal();
  } else {
    total = await countTotal();
  }
  const pages = Math.ceil(total / pageSize);
  const page = Math.min(requestedPage, Math.max(1, pages));
  if (!rows || page !== requestedPage) rows = await pageQuery(page);
  const courses = rows.results.map((row) => {
    const course = { ...row };
    delete course.matchTotal;
    return withCourseListDetails(course);
  });
  return NextResponse.json({
    courses,
    pagination: { page, pageSize, total, pages },
  });
}
