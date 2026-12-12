import { env } from "cloudflare:workers";
import { NextResponse } from "next/server";
import seed from "../../../../data/course-seed.json";
import {
  DEFAULT_CREDIT_CAP, MAX_ALTERNATIVES, collectCandidates, courseSelectionInstructions, courseSelectionSchema, inferOfferingTerm,
  nextNccuTerm, parsePlanTerm, planTerms, prerequisiteTitles, scheduleLearningPath, skillPlanInstructions, skillPlanSchema,
  isCompletedGrade, titleKey, validateCourseSelection, validateSkillPlan, type PathAlternative, type PathCourse,
} from "../../../../lib/ai-learning-path";
import {
  buildBanList, buildTextStats, clusterSimilarCourses, courseGoalText, dropBannedCourses, mergePresetAlternatives, planCandidateSlots, type GroupCourse, type TextStats,
} from "../../../../lib/ai-learning-path-groups";
import {
  describeBackground, describeQuestionnaire, formatTakenBackground, normalizeQuestionnaire, skipFoundationCandidates, type TakenRow,
} from "../../../../lib/ai-learning-path-profile";
import { readStructuredOutput, stageSettings, type Stage } from "../../../../lib/ai-learning-path-models";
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

class UpstreamError extends Error {
  constructor(message: string, readonly code: string, readonly status?: number) { super(message); }
}

type TokenUsage = {
  stage: Stage; model: string; input: number; output: number; reasoningTokens?: number; ms: number; status?: string;
};

async function requestStructured(stage: Stage, instructions: string, input: string, name: string, schema: Record<string, unknown>, signal: AbortSignal, usage: TokenUsage[]) {
  const settings = stageSettings(env, stage);
  const started = Date.now();
  const response = await fetch("https://api.openai.com/v1/responses", {
    method: "POST",
    headers: { "content-type": "application/json", authorization: "Bearer " + env.OPENAI_API_KEY },
    signal,
    body: JSON.stringify({
      model: settings.model,
      store: false,
      instructions,
      input: [{ role: "user", content: [{ type: "input_text", text: input }] }],
      text: { format: { type: "json_schema", name, strict: true, schema } },
      ...(settings.reasoning ? { reasoning: { effort: settings.reasoning } } : {}),
      ...(settings.maxOutputTokens ? { max_output_tokens: settings.maxOutputTokens } : {}),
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
    console.error("AI learning path request failed", stage, settings.model, response?.status, detail.slice(0, 300));
    throw new UpstreamError("AI 服務暫時無法使用，請稍後再試。", "AI_UNAVAILABLE", response?.status);
  }
  const payload = await response.json().catch(() => null) as {
    status?: string; model?: string;
    usage?: { input_tokens?: number; output_tokens?: number; output_tokens_details?: { reasoning_tokens?: number } };
  } | null;
  if (payload?.usage) {
    const reasoningTokens = payload.usage.output_tokens_details?.reasoning_tokens;
    usage.push({
      stage, model: payload.model ?? settings.model, input: payload.usage.input_tokens ?? 0, output: payload.usage.output_tokens ?? 0,
      ...(typeof reasoningTokens === "number" ? { reasoningTokens } : {}), ms: Date.now() - started, ...(payload.status ? { status: payload.status } : {}),
    });
  }
  const { outcome, text, reason } = readStructuredOutput(payload);
  if (outcome === "incomplete") {
    console.error("AI learning path output incomplete", stage, settings.model, reason);
    throw new UpstreamError("AI 的回覆在完成前被截斷，請再試一次；若持續發生，可以把推理強度調低。", "AI_OUTPUT_INCOMPLETE");
  }
  try {
    return text ? JSON.parse(text) as unknown : null;
  } catch {
    return null;
  }
}

async function readTakenCourses(courses: Map<string, CatalogCourse>) {
  const user = await getCurrentPasswordUser().catch(() => null);
  if (!user || !env.DB) return { signedIn: Boolean(user), ids: new Set<string>(), titles: new Set<string>(), rows: 0, completed: [] as TakenRow[] };
  const library = await readTranscriptLibrary(user.id).catch(() => null);
  const rows = library?.activeTranscript?.rows ?? [];
  const statuses = getCourseTranscriptStatuses([...courses.values()], rows);
  // A failed undergraduate course ("recorded") can still be recommended again.
  const ids = new Set([...statuses].filter(([id, status]) => status === "passed" || (status === "recorded" && courses.get(id)?.level !== "大學部")).map(([id]) => id));
  // Parallel sections with the same title count as taken as well.
  const done = rows.filter(({ gradeRaw }) => isCompletedGrade(gradeRaw));
  const titles = new Set(done.map(({ courseName }) => titleKey(courseName)));
  return { signedIn: true, ids, titles, rows: rows.length, completed: done.map(({ courseName, gradeRaw }) => ({ name: courseName, grade: gradeRaw })) };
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
  const questionnaire = normalizeQuestionnaire(body.questionnaire);
  const semesters = intInRange(body.semesters, 4, 1, 8);
  const creditCap = intInRange(body.creditCap, DEFAULT_CREDIT_CAP, 2, 25);
  const start = typeof body.startTerm === "string" && parsePlanTerm(body.startTerm) || nextNccuTerm(new Date());

  const { courses, index } = catalog ??= buildCatalog();
  const taken = await readTakenCourses(courses);
  const isTaken = (course: CatalogCourse) => taken.ids.has(course.id) || taken.titles.has(titleKey(course.title));
  const available = index.filter(({ course }) => !isTaken(course));
  const takenIndex = index.filter(({ course }) => isTaken(course));
  const signal = AbortSignal.timeout(150_000);
  const usage: TokenUsage[] = [];

  try {
    // Step A: goal + what the student already knows -> skills (with current level) and search keywords.
    const background = describeBackground(formatTakenBackground(taken.completed), questionnaire);
    const skills = validateSkillPlan(await requestStructured("skills", skillPlanInstructions, "學習目標：" + goal + (background ? "\n" + background : ""), "learning_path_skills", skillPlanSchema, signal, usage));
    if (!skills.length) return NextResponse.json({ error: "AI 無法從這個目標拆出能力，請換個說法再試。" }, { status: 422 });

    // Step B: deterministic retrieval with the existing course index. Foundation courses are skipped
    // for skills the student already has a base in.
    const retrieved = collectCandidates(skills, courses, (query) => recommendCourses(query, available));
    if (!retrieved.length) return NextResponse.json({ error: "找不到和這個目標相關、而且你還沒修過的政大課程。", skills }, { status: 404 });
    const leveled = skipFoundationCandidates(retrieved, skills);

    // Ban list, before the model runs: courses equivalent to one the student took (similar title and
    // agreeing goals/topics) leave the candidate set entirely, so the model cannot select them.
    const toGroupCourse = (course: CatalogCourse): GroupCourse => ({
      id: course.id, title: course.titleZh, goals: course.objectives, description: course.description, program: course.level, topics: course.topics,
    });
    const takenCourseIds = new Set(takenIndex.map(({ course }) => course.id));
    const clusters = clusterSimilarCourses([...leveled.map(({ course }) => toGroupCourse(course)), ...takenIndex.map(({ course }) => toGroupCourse(course))], goalStats ??= buildTextStats(
      [...courses.values()].map((course) => courseGoalText({ goals: course.objectives, description: course.description }))));
    const titleOf = (id: string) => courses.get(id)?.titleZh ?? id;
    const banList = buildBanList(leveled.map(({ course }) => course.id), takenCourseIds, clusters.pairs);
    const bannedIds = new Set(banList.keys());
    const candidates = leveled.filter(({ course }) => !bannedIds.has(course.id));
    const skipped = [...banList.values()].map(({ id, kind, takenIds }) => ({ id, title: titleOf(id), takenTitles: takenIds.map(titleOf), kind }));
    if (!candidates.length) {
      return NextResponse.json({ error: "這條路徑需要的主要課程你都已經修過了。", code: "ALREADY_SATISFIED", skills, skipped }, { status: 422 });
    }
    // Similar candidates become one slot; unclear title matches are passed on as hints with goals.
    const { slots, hints } = planCandidateSlots(candidates.map(({ course }) => course.id), clusters);

    // The student's taken courses go to the model as read-only background (short goals for the ones
    // related to the goal or behind a ban), never as candidates.
    const takenRelated = collectCandidates(skills, courses, (query) => recommendCourses(query, takenIndex), { limit: 12, perKeyword: 6 });
    const relatedIds = [...new Set([...takenRelated.map(({ course }) => course.id), ...skipped.flatMap(({ takenTitles, id }) => banList.get(id)?.takenIds ?? takenTitles)])].slice(0, 16);
    const backgroundLines = relatedIds.map((id) => JSON.stringify({ title: titleOf(id), goals: (courses.get(id)?.objectives ?? courses.get(id)?.description ?? "").slice(0, 100) }));
    const otherTaken = [...new Set(takenIndex.filter(({ course }) => !relatedIds.includes(course.id)).map(({ course }) => course.titleZh))].slice(0, 60);
    const takenText = takenIndex.length
      ? "已修課程背景（唯讀，不可選）：\n" + backgroundLines.join("\n") + (otherTaken.length ? "\n其他已修：" + otherTaken.join("、") : "") : "";
    const preferenceLines = describeQuestionnaire(questionnaire).filter((text) => /風格|負擔|補充/u.test(text));

    const matchedSkills = new Map(candidates.map(({ course, skills: matched }) => [course.id, matched]));
    // Goals are only sent where they are needed to decide: slots with look-alikes.
    const withGoals = new Set(slots.filter(({ id, alternatives }) => alternatives.length || hints.has(id)).map(({ id }) => id));
    const line = (course: CatalogCourse, extra: Record<string, unknown>) => JSON.stringify({
      id: course.id, title: course.titleZh, credits: course.credits, topics: course.topics,
      ...(course.prerequisites && course.prerequisites !== "無先修設定" ? { prerequisites: course.prerequisites.slice(0, 120) } : {}),
      description: (course.description ?? "").slice(0, 160),
      ...(withGoals.has(course.id) ? { objectives: (course.objectives ?? "").slice(0, 240) } : {}), ...extra,
    });
    const candidateText = slots.map(({ id, alternatives }) => line(courses.get(id)!, {
      matchedSkills: matchedSkills.get(id),
      ...(alternatives.length ? { same_slot_alternatives: alternatives.map(titleOf) } : {}),
      ...(hints.has(id) ? { possible_substitutes: hints.get(id)!.map((other) => ({ id: other, title: titleOf(other) })) } : {}),
    })).join("\n");
    const presets = new Map(slots.filter(({ alternatives }) => alternatives.length).map(({ id, alternatives }) => [id, alternatives]));
    const primaryIds = new Set(slots.map(({ id }) => id));
    const alternativePool = new Set([...primaryIds, ...slots.flatMap(({ alternatives }) => alternatives)]);
    const modelSelection = validateCourseSelection(await requestStructured("select", courseSelectionInstructions, [
      "學習目標：" + goal,
      "希望在 " + semesters + " 個學期內完成，每學期約 " + creditCap + " 學分用於這條路徑。",
      "能力清單（level 是學生目前的程度）：" + JSON.stringify(skills.map(({ name, priority, level, levelBasis }) => ({ name, priority, level, basis: levelBasis }))),
      ...(preferenceLines.length ? ["學生偏好：" + preferenceLines.join("；")] : []),
      ...(takenText ? [takenText] : []),
      "候選課程（每行一門 JSON）：",
      candidateText,
    ].join("\n"), "learning_path_courses", courseSelectionSchema, signal, usage), primaryIds, skills, alternativePool);
    if (!modelSelection.length) return NextResponse.json({ error: "AI 沒有挑出可用的課程，請換個說法再試。", skills }, { status: 422 });
    // Safety net: nothing banned or taken may stay, even if the model sneaks it in.
    const remaining = dropBannedCourses(mergePresetAlternatives(modelSelection, presets, MAX_ALTERNATIVES), new Set([...bannedIds, ...takenCourseIds]));
    if (!remaining.length) {
      return NextResponse.json({ error: "這條路徑需要的主要課程你都已經修過了。", code: "ALREADY_SATISFIED", skills, skipped }, { status: 422 });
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
      grouping: {
        slots: slots.length, preGrouped: slots.reduce((sum, { alternatives }) => sum + alternatives.length, 0), hinted: hints.size,
        banned: skipped.length, foundationSkipped: retrieved.length - leveled.length,
      },
      skipped: skipped.map(({ title, takenTitles, kind }) => ({ title, takenTitles, kind })),
      questionnaire,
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
