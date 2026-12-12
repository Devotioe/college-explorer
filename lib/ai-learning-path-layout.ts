// Manual editing of an AI learning path: a layout is just course ids per semester plus the
// overflow list. Moves and validation are pure so they can be unit-tested and rerun on every drag.
import type { PathCourse, PathPlan, PathTerm } from "./ai-learning-path";

export const OVERFLOW_ID = "overflow";
export type PathLayout = { terms: Record<string, string[]>; overflow: string[] };
export type PathWarningKind = "prerequisite" | "credits" | "term";
export type PathWarning = { kind: PathWarningKind; message: string };
export type PathValidation = {
  courses: Record<string, PathWarning[]>;
  terms: Record<string, PathWarning[]>;
  count: number;
};

export function layoutFromPlan(plan: Pick<PathPlan, "terms" | "overflow">): PathLayout {
  return {
    terms: Object.fromEntries(plan.terms.map(({ term, courses }) => [term, courses.map(({ id }) => id)])),
    overflow: plan.overflow.map(({ id }) => id),
  };
}

export function layoutContainers(layout: PathLayout): [string, string[]][] {
  return [...Object.entries(layout.terms), [OVERFLOW_ID, layout.overflow]];
}

export function findContainer(layout: PathLayout, id: string): string | undefined {
  if (id === OVERFLOW_ID || id in layout.terms) return id;
  return layoutContainers(layout).find(([, ids]) => ids.includes(id))?.[0];
}

function listOf(layout: PathLayout, container: string) {
  return container === OVERFLOW_ID ? layout.overflow : layout.terms[container];
}

function withList(layout: PathLayout, container: string, ids: string[]): PathLayout {
  return container === OVERFLOW_ID
    ? { ...layout, overflow: ids }
    : { ...layout, terms: { ...layout.terms, [container]: ids } };
}

// Moves a course next to "overId" (another course, or a container id to append to). Moving inside
// one container reorders it; moving between containers inserts before the target course.
export function moveCourse(layout: PathLayout, activeId: string, overId: string): PathLayout {
  const from = findContainer(layout, activeId);
  const to = findContainer(layout, overId);
  if (!from || !to || activeId === overId || from === activeId || activeId === to) return layout;
  const source = listOf(layout, from);
  const target = listOf(layout, to);
  const fromIndex = source.indexOf(activeId);
  if (fromIndex < 0) return layout;
  const overIndex = overId === to ? target.length : target.indexOf(overId);
  if (from === to) {
    const next = source.filter((id) => id !== activeId);
    next.splice(Math.min(overIndex, next.length), 0, activeId);
    return next.every((id, index) => id === source[index]) ? layout : withList(layout, from, next);
  }
  const without = withList(layout, from, source.filter((id) => id !== activeId));
  const next = [...target];
  next.splice(overIndex, 0, activeId);
  return withList(without, to, next);
}

// Puts a course in the place of another one (used when swapping in an alternative).
export function replaceInLayout(layout: PathLayout, oldId: string, newId: string): PathLayout {
  const swap = (ids: string[]) => ids.map((id) => id === oldId ? newId : id);
  return { terms: Object.fromEntries(Object.entries(layout.terms).map(([term, ids]) => [term, swap(ids)])), overflow: swap(layout.overflow) };
}

// Drops ids that no longer exist and appends courses the layout does not know about
// (for example data stored before the course list changed) to the overflow list.
export function reconcileLayout(layout: PathLayout | null | undefined, courses: readonly Pick<PathCourse, "id">[], terms: readonly PathTerm[]): PathLayout | null {
  if (!layout || typeof layout !== "object" || !layout.terms || !Array.isArray(layout.overflow)) return null;
  const known = new Set(courses.map(({ id }) => id));
  const seen = new Set<string>();
  const keep = (ids: unknown) => (Array.isArray(ids) ? ids : []).filter((id): id is string => typeof id === "string" && known.has(id) && !seen.has(id) && Boolean(seen.add(id)));
  const result: PathLayout = { terms: Object.fromEntries(terms.map(({ term }) => [term, keep(layout.terms[term])])), overflow: keep(layout.overflow) };
  for (const { id } of courses) if (!seen.has(id)) result.overflow.push(id);
  return result;
}

export function termMatchesOffering(kind: PathCourse["term"], term: string) {
  if (kind === "spring") return term.endsWith("-2");
  if (kind === "fall") return term.endsWith("-1");
  return true;
}

// Non-blocking checks for a manual layout: prerequisites must sit in an earlier semester
// than the course that needs them, semesters stay within the credit cap, and a course should
// be placed in a semester it is usually offered.
export function validateLayout(layout: PathLayout, courses: readonly PathCourse[], terms: readonly PathTerm[], creditCap: number): PathValidation {
  const byId = new Map(courses.map((course) => [course.id, course]));
  const termIndex = new Map(terms.map(({ term }, index) => [term, index]));
  const labels = new Map(terms.map(({ term, label }) => [term, label]));
  const result: PathValidation = { courses: {}, terms: {}, count: 0 };
  const add = (bucket: Record<string, PathWarning[]>, key: string, warning: PathWarning) => {
    (bucket[key] ??= []).push(warning);
    result.count += 1;
  };

  for (const [term, ids] of layoutContainers(layout)) {
    if (term === OVERFLOW_ID) continue;
    const index = termIndex.get(term);
    if (index === undefined) continue;
    const credits = ids.reduce((sum, id) => sum + Math.max(0, byId.get(id)?.credits ?? 0), 0);
    // A lone course above the cap is unavoidable, so it is not worth a warning.
    if (credits > creditCap && ids.length > 1) {
      add(result.terms, term, { kind: "credits", message: "這學期共 " + credits + " 學分，超過每學期 " + creditCap + " 學分的上限" });
    }
    for (const id of ids) {
      const course = byId.get(id);
      if (!course) continue;
      if (!termMatchesOffering(course.term, term)) {
        add(result.courses, id, { kind: "term", message: "這門課通常只在" + (course.term === "fall" ? "上" : "下") + "學期開，" + (labels.get(term) ?? term) + "可能沒有開課" });
      }
      for (const dep of course.dependsOn) {
        const prerequisite = byId.get(dep);
        if (!prerequisite) continue;
        const depTerm = findContainer(layout, dep);
        const depIndex = depTerm === undefined || depTerm === OVERFLOW_ID ? undefined : termIndex.get(depTerm);
        if (depIndex === undefined) {
          add(result.courses, id, { kind: "prerequisite", message: "先修課「" + prerequisite.title + "」在延伸選修，尚未排進學期" });
        } else if (depIndex === index) {
          add(result.courses, id, { kind: "prerequisite", message: "先修課「" + prerequisite.title + "」和這門課在同一學期" });
        } else if (depIndex > index) {
          add(result.courses, id, { kind: "prerequisite", message: "先修課「" + prerequisite.title + "」排在這門課之後" });
        }
      }
    }
  }
  return result;
}
