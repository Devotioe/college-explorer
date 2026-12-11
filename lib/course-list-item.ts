import courseContinuations from "../data/course-continuations.json";
import { getCoursePrerequisites, getReviewedEnglishDescription } from "./course-detail-text";
import { getLatestNccuOfferingTerm, getNccuOfferingCodes } from "./nccu-offerings";

export type CourseListItem = {
  id: string;
  school: "NTHU" | "NCCU";
  code: string;
  titleZh: string;
  titleEn: string;
  department: string;
  credits: number;
  level: string;
  topics: string;
  teacher?: string | null;
  language?: string | null;
  schedule?: string | null;
  semester?: string | null;
  capacity?: number | null;
  description?: string | null;
  englishSummary?: string;
  objectives?: string | null;
  prerequisites?: string | null;
  offeringCodes?: string[];
  latestOfferingTerm?: string;
  continuationSuggestions?: string[][];
};

export type CoursePage = {
  courses: CourseListItem[];
  pagination: { page: number; pageSize: number; total: number; pages: number };
};

const continuations: Record<string, string[][] | undefined> = courseContinuations;

export function withCourseListDetails(course: CourseListItem): CourseListItem {
  const offeringCodes = getNccuOfferingCodes(course.id);
  return {
    ...course,
    englishSummary: getReviewedEnglishDescription(course.id, course.description),
    prerequisites: getCoursePrerequisites(course.id, course.prerequisites),
    continuationSuggestions: continuations[course.id],
    ...(offeringCodes.length ? { offeringCodes, latestOfferingTerm: getLatestNccuOfferingTerm(course.id) } : {}),
  };
}

export function coursePageNumber(value: unknown, fallback: number, max: number) {
  if ((typeof value !== "number" && typeof value !== "string") || value === "") return fallback;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? Math.min(max, Math.max(1, Math.floor(parsed))) : fallback;
}
