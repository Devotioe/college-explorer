// The student's home school (本校) and the red badge a course from the other school gets.
// Pure helpers shared by the client, the API routes and the tests.

export type School = "NCCU" | "NTHU";
export const SCHOOLS: readonly School[] = ["NCCU", "NTHU"];
export const DEFAULT_HOME_SCHOOL: School = "NCCU";
export const HOME_SCHOOL_KEY = "course-compass-home-school";
export const schoolNames: Record<School, string> = { NCCU: "政大", NTHU: "清大" };
// Retrieval score of a course from the other school relative to a home-school course.
export const OTHER_SCHOOL_WEIGHT = 0.5;

export function parseSchool(value: unknown): School | undefined {
  return value === "NCCU" || value === "NTHU" ? value : undefined;
}

export function otherSchool(school: School): School {
  return school === "NCCU" ? "NTHU" : "NCCU";
}

// Course ids are "nccu-…" / "nthu-…"; older saved paths carry no school field, so the id decides.
export function courseSchool(course: { id: string; school?: string | null }): School {
  return parseSchool(course.school) ?? (course.id.startsWith("nthu-") ? "NTHU" : "NCCU");
}

// The label of the red badge: the school's name when the course is not from the home school.
export function schoolBadge(course: { id: string; school?: string | null }, home: School): string | null {
  const school = courseSchool(course);
  return school === home ? null : schoolNames[school];
}

// Schools whose courses may be candidates, home school first.
export function schoolScope(home: School, includeOther: boolean): School[] {
  return includeOther ? [home, otherSchool(home)] : [home];
}

// Whether a course belongs to one of the schools in scope (see schoolScope).
export function inSchoolScope(course: { id: string; school?: string | null }, scope: readonly School[]) {
  return scope.includes(courseSchool(course));
}

export function schoolWeight(course: { id: string; school?: string | null }, home: School) {
  return courseSchool(course) === home ? 1 : OTHER_SCHOOL_WEIGHT;
}

// Body of the settings API (PATCH /api/auth/settings).
export function parseSettingsBody(value: unknown): { ok: true; homeSchool: School } | { ok: false; error: string } {
  const body = value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
  const homeSchool = parseSchool(body.homeSchool);
  return homeSchool ? { ok: true, homeSchool } : { ok: false, error: "本校只能是政大（NCCU）或清大（NTHU）。" };
}

// The toggle as the AI path request sends it: only a real true switches it on.
export function parseIncludeOther(value: unknown) {
  return value === true;
}
