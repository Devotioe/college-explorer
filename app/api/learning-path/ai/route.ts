import { env } from "cloudflare:workers";
import { NextResponse } from "next/server";
import seed from "../../../../data/course-seed.json";
import {
  DEFAULT_CREDIT_CAP, MAX_ALTERNATIVES, collectCandidates, dropSatisfiedGroups, courseSelectionInstructions, courseSelectionSchema, inferOfferingTerm,
  nextNccuTerm, parsePlanTerm, planTerms, prerequisiteTitles, scheduleLearningPath, skillPlanInstructions, skillPlanSchema,
  isCompletedGrade, titleKey, validateCourseSelection, validateSkillPlan, type PathAlternative, type PathCourse,
} from "../../../../lib/ai-learning-path";
import {
  buildTextStats, clusterSimilarCourses, courseGoalText, mergePresetAlternatives, planCandidateSlots, type GroupCourse, type TextStats,
} from "../../../../lib/ai-learning-path-groups";
import { getCourseTranscriptStatuses } from "../../../../lib/course-map";
import { indexRecommendationCourses, recommendCourses } from "../../../../lib/course-recommendations";
import { getCurrentPasswordUser } from "../../../../lib/password-auth";
import { readTranscriptLibrary } from "../../../../lib/transcript-library";

type SeedCourse = (typeof seed.records)[number]["course"];
type CatalogCourse = SeedCourse & { title: string; teacher: string };

let goalStats: TextStats | undefined;
let catalog: { courses: Map<string, CatalogCourse>; index: ReturnType<typeof indexRecommendationCourses<CatalogCourse>> } | undefined;

function buildCatalog() {
  const courses = new Map<string, CatalogCourse>();
  for (const { course, offerings } of seed.records) {
    if (course.school !== "NCCU") continue;
    courses.set(course.id, {
      ...course, title: course.titleZh,
      teacher: [...new Set(offerings.map(({ teacher }: { teacher?: string | null }) => teacher).filter(Boolean))].join("・"),
    });
  }
  return { courses, index: indexRecommendationCourses([...courses.values()]) };
}

function extractOutputText(payload: unknown) {
  const response = payload as { output?: Array<{ content?: Array<{ type?: string; text?: string }> }> };
  for (const item of response.output ?? []) {
    for (const content of item.content ?? []) if (content.type === "output_text" && content.text) return content.text;
  }
  return null;
}

class UpstreamError extends Error {
  constructor(message: string, readonly code: string, readonly status?: number) { super(message); }
}

type TokenUsage = { input: number; output: number; model: string };

async function requestStructured(instructions: string, input: string, name: string, schema: Record<string, unknown>, signal: AbortSignal, usage: TokenUsage[]) {
  const response = await fetch("https://api.openai.com/v1/responses", {
    method: "POST",
    headers: { "content-type": "application/json", authorization: "Bearer " + env.OPENAI_API_KEY },
    signal,
    body: JSON.stringify({
      model: env.OPENAI_LEARNING_PATH_MODEL ?? "gpt-4.1-mini",
      store: false,
      instructions,
      input: [{ role: "user", content: [{ type: "input_text", text: input }] }],
      text: { format: { type: "json_schema", name, strict: true, schema } },
    }),
  }).catch(() => null);
  if (!response?.ok) {
    if (response?.status === 429) {
      const upstream = await response.json().catch(() => null) as { error?: { code?: string } } | null;
      if (upstream?.error?.code === "credit_balance_exhausted" || upstream?.error?.code === "insufficient_quota") {
        throw new UpstreamError("OpenAI API 額度已用完，請補充額度後再試。", "AI_QUOTA_EXHAUSTED");
      }
    }
    const detail = response ? await response.text().catch(() => "") : "network error";
    console.error("AI learning path request failed", response?.status, detail.slice(0, 300));
    throw new UpstreamError("AI 服務暫時無法使用，請稍後再試。", "AI_UNAVAILABLE", response?.status);
  }
  const payload = await response.json().catch(() => null) as { usage?: { input_tokens?: number; output_tokens?: number }; model?: string } | null;
  if (payload?.usage) usage.push({ input: payload.usage.input_tokens ?? 0, output: payload.usage.output_tokens ?? 0, model: payload.model ?? "" });
  const text = extractOutputText(payload);
  try {
    return text ? JSON.parse(text) as unknown : null;
  } catch {
    return null;
  }
}

async function readTakenCourses(courses: Map<string, CatalogCourse>) {
  const user = await getCurrentPasswordUser().catch(() => null);
  if (!user || !env.DB) return { signedIn: Boolean(user), ids: new Set<string>(), titles: new Set<string>(), rows: 0 };
  const library = await readTranscriptLibrary(user.id).catch(() => null);
  const rows = library?.activeTranscript?.rows ?? [];
  const statuses = getCourseTranscriptStatuses([...courses.values()], rows);
  // A failed undergraduate course ("recorded") can still be recommended again.
  const ids = new Set([...statuses].filter(([id, status]) => status === "passed" || (status === "recorded" && courses.get(id)?.level !== "大學部")).map(([id]) => id));
  // Parallel sections with the same title count as taken as well.
  const titles = new Set(rows.filter(({ gradeRaw }) => isCompletedGrade(gradeRaw)).map(({ courseName }) => titleKey(courseName)));
  return { signedIn: true, ids, titles, rows: rows.length };
}

function intInRange(value: unknown, fallback: number, min: number, max: number) {
  const number = typeof value === "number" ? value : typeof value === "string" ? Number(value) : NaN;
  return Number.isInteger(number) ? Math.min(max, Math.max(min, number)) : fallback;
}

export async function POST(request: Request) {
  const value = await request.json().catch(() => null);
  const body = value && typeof value === "object" ? value as Record<string, unknown> : {};
  const goal = typeof body.goal === "string" ? body.goal.normalize("NFKC").trim() : "";
  if (goal.length < 2 || goal.length > 300) return NextResponse.json({ error: "請用 2 到 300 字描述你想學會什麼。" }, { status: 400 });
  if (body.school && body.school !== "NCCU") {
    return NextResponse.json({ error: "AI 學習路徑目前只支援政大課程。", code: "SCHOOL_NOT_SUPPORTED" }, { status: 400 });
  }
  if (!env.OPENAI_API_KEY) {
    return NextResponse.json({ error: "AI 學習路徑尚未設定 OPENAI_API_KEY，請在 .dev.vars 或 Worker secret 加上金鑰。", code: "AI_NOT_CONFIGURED" }, { status: 503 });
  }
  const semesters = intInRange(body.semesters, 4, 1, 8);
  const creditCap = intInRange(body.creditCap, DEFAULT_CREDIT_CAP, 2, 25);
  const start = typeof body.startTerm === "string" && parsePlanTerm(body.startTerm) || nextNccuTerm(new Date());

  const { courses, index } = catalog ??= buildCatalog();
  const taken = await readTakenCourses(courses);
  const isTaken = (course: CatalogCourse) => taken.ids.has(course.id) || taken.titles.has(titleKey(course.title));
  const available = index.filter(({ course }) => !isTaken(course));
  const takenIndex = index.filter(({ course }) => isTaken(course));
  const signal = AbortSignal.timeout(60_000);
  const usage: TokenUsage[] = [];

  try {
    // Step A: goal -> skills and search keywords.
    const skills = validateSkillPlan(await requestStructured(skillPlanInstructions, "學習目標：" + goal, "learning_path_skills", skillPlanSchema, signal, usage));
    if (!skills.length) return NextResponse.json({ error: "AI 無法從這個目標拆出能力，請換個說法再試。" }, { status: 422 });

    // Step B: deterministic retrieval with the existing course index.
    const candidates = collectCandidates(skills, courses, (query) => recommendCourses(query, available));
    if (!candidates.length) return NextResponse.json({ error: "找不到和這個目標相關、而且你還沒修過的政大課程。", skills }, { status: 404 });

    // Pre-grouping: courses with similar titles are compared by goals and topics (no LLM). Groups
    // become one slot, groups the student already has a course in are satisfied, and unclear
    // title matches are passed to the model as hints with their goals.
    const toGroupCourse = (course: CatalogCourse): GroupCourse => ({
      id: course.id, title: course.titleZh, goals: course.objectives, description: course.description, program: course.level, topics: course.topics,
    });
    const takenCourseIds = new Set(takenIndex.map(({ course }) => course.id));
    const clusters = clusterSimilarCourses([...candidates.map(({ course }) => toGroupCourse(course)), ...takenIndex.map(({ course }) => toGroupCourse(course))], goalStats ??= buildTextStats(
      [...courses.values()].map((course) => courseGoalText({ goals: course.objectives, description: course.description }))));
    const titleOf = (id: string) => courses.get(id)?.titleZh ?? id;
    const { slots, satisfied: preSatisfied, hints } = planCandidateSlots(candidates.map(({ course }) => course.id), takenCourseIds, clusters, titleOf);
    if (!slots.length) {
      return NextResponse.json({ error: "這條路徑需要的主要課程你都已經修過了。", code: "ALREADY_SATISFIED", skills, satisfiedGroups: preSatisfied }, { status: 422 });
    }

    // Courses the student already took that look like the goal are listed too, flagged, so the
    // model can tell when a candidate repeats something already learned.
    const takenCandidates = takenIndex.length
      ? collectCandidates(skills, courses, (query) => recommendCourses(query, takenIndex), { limit: 12, perKeyword: 6 }) : [];
    const matchedSkills = new Map(candidates.map(({ course, skills: matched }) => [course.id, matched]));
    const hintedTaken = new Set([...hints.values()].flat().filter((id) => takenCourseIds.has(id)));
    const takenLineIds = [...new Set([...takenCandidates.map(({ course }) => course.id), ...hintedTaken])];
    // Goals are only sent where they are needed to decide: slots with look-alikes and the hinted courses.
    const withGoals = new Set([...slots.filter(({ id, alternatives }) => alternatives.length || hints.has(id)).map(({ id }) => id), ...hintedTaken]);
    const line = (course: CatalogCourse, extra: Record<string, unknown>) => JSON.stringify({
      id: course.id, title: course.titleZh, credits: course.credits, topics: course.topics,
      ...(course.prerequisites && course.prerequisites !== "無先修設定" ? { prerequisites: course.prerequisites.slice(0, 120) } : {}),
      description: (course.description ?? "").slice(0, 160),
      ...(withGoals.has(course.id) ? { objectives: (course.objectives ?? "").slice(0, 240) } : {}), ...extra,
    });
    const candidateText = [
      ...slots.map(({ id, alternatives }) => line(courses.get(id)!, {
        matchedSkills: matchedSkills.get(id),
        ...(alternatives.length ? { same_slot_alternatives: alternatives.map(titleOf) } : {}),
        ...(hints.has(id) ? { possible_substitutes: hints.get(id)!.map((other) => ({ id: other, title: titleOf(other) })) } : {}),
      })),
      ...takenLineIds.map((id) => line(courses.get(id)!, { already_taken: true })),
    ].join("\n");
    const presets = new Map(slots.filter(({ alternatives }) => alternatives.length).map(({ id, alternatives }) => [id, alternatives]));
    const primaryIds = new Set([...slots.map(({ id }) => id), ...takenLineIds]);
    const alternativePool = new Set([...primaryIds, ...slots.flatMap(({ alternatives }) => alternatives)]);
    const modelSelection = validateCourseSelection(await requestStructured(courseSelectionInstructions, [
      "學習目標：" + goal,
      "希望在 " + semesters + " 個學期內完成，每學期約 " + creditCap + " 學分用於這條路徑。",
      "能力清單：" + JSON.stringify(skills),
      "候選課程（每行一門 JSON）：",
      candidateText,
    ].join("\n"), "learning_path_courses", courseSelectionSchema, signal, usage), primaryIds, skills, alternativePool);
    if (!modelSelection.length) return NextResponse.json({ error: "AI 沒有挑出可用的課程，請換個說法再試。", skills }, { status: 422 });
    const selection = mergePresetAlternatives(modelSelection, presets, MAX_ALTERNATIVES);

    // A group the student already has a course in is satisfied, so its slot leaves the path.
    const { selection: remaining, satisfied } = dropSatisfiedGroups(selection, takenCourseIds);
    const coveredTaken = new Set(preSatisfied.flatMap(({ takenTitles }) => takenTitles));
    const satisfiedGroups = [...preSatisfied, ...satisfied.map(({ courseId, takenIds }) => ({
      title: titleOf(courseId), takenTitles: takenIds.map(titleOf),
    })).filter(({ takenTitles }) => !takenTitles.every((title) => coveredTaken.has(title)))];
    if (!remaining.length) {
      return NextResponse.json({ error: "這條路徑需要的主要課程你都已經修過了。", code: "ALREADY_SATISFIED", skills, satisfiedGroups }, { status: 422 });
    }

    // Official prerequisites from the syllabus also order the selected courses.
    const selectedByTitle = new Map(remaining.map(({ courseId }) => [titleKey(courses.get(courseId)?.titleZh ?? ""), courseId]));
    const describeCourse = (course: CatalogCourse, extra: Set<string>) => {
      const notes: string[] = [];
      const dependsOn = extra;
      for (const title of prerequisiteTitles(course.prerequisites)) {
        const key = titleKey(title);
        const selected = selectedByTitle.get(key);
        if (selected && selected !== course.id) dependsOn.add(selected);
        else if (!taken.titles.has(key)) notes.push("官方先修：" + title + "（未排入路徑，請自行確認）");
      }
      const term = inferOfferingTerm(course.offeredTerms);
      if (term === "unknown") notes.push("近年沒有開課紀錄，開課學期待確認");
      return {
        id: course.id, code: course.code, title: course.titleZh, credits: Number(course.credits) || 0, department: course.department,
        level: course.level, dependsOn: [...dependsOn], term, notes,
      };
    };
    const pathCourses: PathCourse[] = remaining.map((item) => {
      const course = courses.get(item.courseId)!;
      return {
        ...describeCourse(course, new Set(item.dependsOn)), skill: item.skill, reason: item.reason, orderReason: item.orderReason, priority: item.priority,
        alternatives: item.alternatives.flatMap(({ courseId, note }): PathAlternative[] => {
          const alternative = courses.get(courseId);
          return alternative ? [{ ...describeCourse(alternative, new Set()), note }] : [];
        }),
      };
    });

    const terms = planTerms(start, semesters);
    return NextResponse.json({
      goal, school: "NCCU", startTerm: terms[0].term, semesters, creditCap, skills, courses: pathCourses,
      plan: scheduleLearningPath(pathCourses, terms, creditCap),
      candidateCount: candidates.length,
      grouping: { slots: slots.length, preGrouped: slots.reduce((sum, { alternatives }) => sum + alternatives.length, 0), hinted: hints.size, satisfiedBeforeModel: preSatisfied.length },
      satisfiedGroups,
      usage: {
        calls: usage,
        inputTokens: usage.reduce((sum, item) => sum + item.input, 0),
        outputTokens: usage.reduce((sum, item) => sum + item.output, 0),
      },
      transcript: { signedIn: taken.signedIn, rows: taken.rows, excludedCourses: index.length - available.length },
    });
  } catch (error) {
    if (error instanceof UpstreamError) return NextResponse.json({ error: error.message, code: error.code, upstreamStatus: error.status }, { status: 502 });
    if (error instanceof Error && error.name === "TimeoutError") return NextResponse.json({ error: "AI 回應逾時，請稍後再試。" }, { status: 504 });
    throw error;
  }
}
