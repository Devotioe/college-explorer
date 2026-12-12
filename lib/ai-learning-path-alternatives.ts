// Swapping a path course for one of its alternatives (a similar course). The slot keeps its
// place in the path: skill, priority, ordering reason and dependencies stay with the slot, and
// courses that depended on the old course now depend on the new one.
import type { PathAlternative, PathCourse } from "./ai-learning-path";

export type SwapStep = [slotId: string, alternativeId: string];

function toAlternative(course: PathCourse, note: string): PathAlternative {
  return {
    id: course.id, code: course.code, title: course.title, credits: course.credits, department: course.department,
    level: course.level, term: course.term, note, notes: course.notes, dependsOn: course.dependsOn,
  };
}

export function swapAlternative(courses: readonly PathCourse[], slotId: string, alternativeId: string): PathCourse[] {
  const slot = courses.find(({ id }) => id === slotId);
  const alternative = slot?.alternatives?.find(({ id }) => id === alternativeId);
  if (!slot || !alternative || courses.some(({ id }) => id === alternativeId)) return courses as PathCourse[];
  const swapped: PathCourse = {
    id: alternative.id, code: alternative.code, title: alternative.title, credits: alternative.credits,
    department: alternative.department, level: alternative.level, term: alternative.term,
    skill: slot.skill, priority: slot.priority, orderReason: slot.orderReason,
    reason: alternative.note || "與「" + slot.title + "」內容相近，可以替換。",
    dependsOn: [...new Set([...slot.dependsOn, ...alternative.dependsOn])].filter((id) => id !== alternative.id && id !== slot.id),
    notes: alternative.notes,
    alternatives: [toAlternative(slot, "原本推薦的課程"), ...(slot.alternatives ?? []).filter(({ id }) => id !== alternativeId)],
  };
  return courses.map((course) => course.id === slotId ? swapped : {
    ...course,
    dependsOn: [...new Set(course.dependsOn.map((id) => id === slotId ? alternativeId : id))],
  });
}

// Replays the user's swaps on the courses the AI returned, skipping steps that no longer apply.
export function applySwaps(courses: readonly PathCourse[], steps: readonly SwapStep[] | null | undefined): PathCourse[] {
  return (steps ?? []).reduce((current, step) => Array.isArray(step) ? swapAlternative(current, step[0], step[1]) : current, courses as PathCourse[]);
}
