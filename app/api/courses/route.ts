import { env } from "cloudflare:workers";
import { NextResponse } from "next/server";
import { getCoursePrerequisites } from "../../../lib/course-detail-text";
import { getLatestNccuOfferingTerm, getNccuOfferingCodes, getNccuOfferingCourseIds } from "../../../lib/nccu-offerings";

function numberParam(value: string | null, fallback: number, min: number, max: number) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? Math.min(max, Math.max(min, Math.floor(parsed))) : fallback;
}

export async function GET(request: Request) {
  if (!env.DB) return NextResponse.json({ error: "D1 尚未連線" }, { status: 503 });
  const url = new URL(request.url);
  const page = numberParam(url.searchParams.get("page"), 1, 1, 10000);
  const pageSize = numberParam(url.searchParams.get("pageSize"), 60, 1, 500);
  const query = url.searchParams.get("q")?.trim().toLowerCase() ?? "";
  const school = url.searchParams.get("school")?.trim() ?? "";
  const level = url.searchParams.get("level")?.trim() ?? "";
  const language = url.searchParams.get("language")?.trim() ?? "";
  const clauses: string[] = [];
  const bindings: unknown[] = [];
  const tokens = query.split(/\s+/u).filter(Boolean).slice(0, 6);
  if (tokens.length > 0) {
    for (const token of tokens) {
      const offeringCourseIds = getNccuOfferingCourseIds(token);
      const offeringMatches = offeringCourseIds.length ? ` OR c.id IN (${offeringCourseIds.map(() => "?").join(",")})` : "";
      clauses.push(`(lower(c.title_zh) LIKE ? OR lower(c.title_en) LIKE ? OR lower(c.code) LIKE ? OR lower(c.department) LIKE ? OR lower(c.topics) LIKE ? OR lower(coalesce(o.teacher, '')) LIKE ? OR lower(coalesce(c.description, '')) LIKE ? OR lower(coalesce(c.objectives, '')) LIKE ?${offeringMatches})`);
      const like = `%${token}%`;
      bindings.push(like, like, like, like, like, like, like, like, ...offeringCourseIds);
    }
  }
  if (school) { clauses.push("c.school = ?"); bindings.push(school); }
  if (level) { clauses.push("c.level = ?"); bindings.push(level); }
  if (language === "英文") { clauses.push("coalesce(o.language, '') LIKE '%英%'"); }
  else if (language === "中文") { clauses.push("coalesce(o.language, '') NOT LIKE '%英%'"); }
  else if (language) { clauses.push("o.language = ?"); bindings.push(language); }
  const where = clauses.length ? `WHERE ${clauses.join(" AND ")}` : "";
  const baseJoin = `FROM courses c LEFT JOIN course_offerings o ON o.id = (SELECT id FROM course_offerings x WHERE x.course_id = c.id ORDER BY x.semester DESC, x.id LIMIT 1)`;
  const countRow = await env.DB.prepare(`SELECT count(*) AS total ${baseJoin} ${where}`).bind(...bindings).first<{ total: number }>();
  const orderClause = tokens.length > 0
    ? `ORDER BY CASE
        WHEN lower(c.code) = ? OR lower(c.title_zh) = ? OR lower(c.title_en) = ? THEN 0
        WHEN lower(c.title_zh) LIKE ? OR lower(c.title_en) LIKE ? THEN 1
        WHEN lower(coalesce(o.teacher, '')) LIKE ? OR lower(c.department) LIKE ? OR lower(c.topics) LIKE ? THEN 2
        ELSE 3
      END, c.school, c.code`
    : `ORDER BY c.school, c.code`;
  const orderBindings = tokens.length > 0
    ? [query, query, query, `%${tokens[0]}%`, `%${tokens[0]}%`, `%${tokens[0]}%`, `%${tokens[0]}%`, `%${tokens[0]}%`]
    : [];
  const rows = await env.DB.prepare(`
    SELECT c.id, c.school, c.code, c.title_zh AS titleZh, c.title_en AS titleEn,
      c.department, c.credits, c.level, c.topics, c.prerequisites,
      substr(coalesce(c.description, ''), 1, 600) AS description,
      substr(coalesce(c.objectives, ''), 1, 600) AS objectives,
      o.semester, o.teacher,
      o.language, o.schedule, o.capacity
    ${baseJoin} ${where}
    ${orderClause}
    LIMIT ? OFFSET ?
  `).bind(...bindings, ...orderBindings, pageSize, (page - 1) * pageSize).all();
  return NextResponse.json({
    courses: rows.results.map((row) => {
      const id = String(row.id);
      const offeringCodes = getNccuOfferingCodes(id);
      return { ...row, prerequisites: getCoursePrerequisites(id, row.prerequisites),
        ...(offeringCodes.length ? { offeringCodes, latestOfferingTerm: getLatestNccuOfferingTerm(id) } : {}) };
    }),
    pagination: { page, pageSize, total: Number(countRow?.total ?? 0), pages: Math.ceil(Number(countRow?.total ?? 0) / pageSize) },
  });
}
