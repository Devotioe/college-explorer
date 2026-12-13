import { aiLearningPaths } from "../../../../db/schema";
import type { SavedPathMeta } from "../../../../lib/ai-learning-path-saved";

// The columns a list needs (everything but the big result text).
export const pathMetaColumns = {
  id: aiLearningPaths.id, name: aiLearningPaths.name, goal: aiLearningPaths.goal, semesters: aiLearningPaths.semesters,
  creditCap: aiLearningPaths.creditCap, courseCount: aiLearningPaths.courseCount, createdAt: aiLearningPaths.createdAt, updatedAt: aiLearningPaths.updatedAt,
};

export function pathMeta(row: { id: string; name: string; goal: string; semesters: number; creditCap: number; courseCount: number; createdAt: Date; updatedAt: Date }): SavedPathMeta {
  return {
    id: row.id, name: row.name, goal: row.goal, semesters: row.semesters, creditCap: row.creditCap, courseCount: row.courseCount,
    createdAt: row.createdAt.getTime(), updatedAt: row.updatedAt.getTime(),
  };
}
