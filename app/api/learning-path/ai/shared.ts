import { env } from "cloudflare:workers";
import { NextResponse } from "next/server";
import seed from "../../../../data/course-seed.json";
import {
  currentPathInstructions, describeCurrentPath, isCompletedGrade, sanitizeCurrentPath, skillPlanInstructions, skillPlanSchema, titleKey, validateStageOne,
  type CurrentPath, type PathMode, type PathSkill, type SkillQuestion,
} from "../../../../lib/ai-learning-path";
import { parseIncludeOther, parseSchool, DEFAULT_HOME_SCHOOL, type School } from "../../../../lib/home-school";
import { describeBackground, formatTakenBackground, type TakenRow } from "../../../../lib/ai-learning-path-profile";
import { readStructuredOutput, stageSettings, type Stage } from "../../../../lib/ai-learning-path-models";
import { getCourseTranscriptStatuses } from "../../../../lib/course-map";
import { indexRecommendationCourses } from "../../../../lib/course-recommendations";
import { getCurrentPasswordUser } from "../../../../lib/password-auth";
import { enforceRateLimit } from "../../../../lib/request-rate-limit";
import { readTranscriptLibrary } from "../../../../lib/transcript-library";

// Shared by the two steps of the AI learning path: step one (skills + questions) and step two (the path).

export type SeedCourse = (typeof seed.records)[number]["course"];
export type CatalogCourse = SeedCourse & { title: string; teacher: string };

let catalogCache: { courses: Map<string, CatalogCourse>; index: ReturnType<typeof indexRecommendationCourses<CatalogCourse>> } | undefined;

function buildCatalog() {
  const courses = new Map<string, CatalogCourse>();
  for (const { course, offerings } of seed.records) {
    if (!parseSchool(course.school)) continue;
    courses.set(course.id, {
      ...course, title: course.titleZh,
      teacher: [...new Set(offerings.map(({ teacher }: { teacher?: string | null }) => teacher).filter(Boolean))].join("・"),
    });
  }
  return { courses, index: indexRecommendationCourses([...courses.values()]) };
}

export class UpstreamError extends Error {
  constructor(message: string, readonly code: string, readonly status?: number) { super(message); }
}

export type TokenUsage = {
  stage: Stage; model: string; input: number; output: number; reasoningTokens?: number; ms: number; status?: string;
};

export async function requestStructured(stage: Stage, instructions: string, input: string, name: string, schema: Record<string, unknown>, signal: AbortSignal, usage: TokenUsage[]) {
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
  if (signal.aborted) throw signal.reason;
  if (!response?.ok) {
    if (response?.status === 429) {
      const upstream = await response.json().catch(() => null) as { error?: { code?: string } } | null;
      if (upstream?.error?.code === "credit_balance_exhausted" || upstream?.error?.code === "insufficient_quota") {
        throw new UpstreamError("OpenAI API 額度已用完，請補充額度後再試。", "AI_QUOTA_EXHAUSTED");
      }
    }
    console.error("AI learning path request failed", stage, settings.model, response?.status);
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

export async function readTakenCourses(courses: Map<string, CatalogCourse>, userId: string) {
  const library = await readTranscriptLibrary(userId).catch(() => null);
  const rows = library?.activeTranscript?.rows ?? [];
  const statuses = getCourseTranscriptStatuses([...courses.values()], rows);
  // A failed undergraduate course ("recorded") can still be recommended again.
  const ids = new Set([...statuses].filter(([id, status]) => status === "passed" || (status === "recorded" && courses.get(id)?.level !== "大學部")).map(([id]) => id));
  // Parallel sections with the same title count as taken as well.
  const done = rows.filter(({ gradeRaw }) => isCompletedGrade(gradeRaw));
  const titles = new Set(done.map(({ courseName }) => titleKey(courseName)));
  return { signedIn: true, ids, titles, rows: rows.length, completed: done.map(({ courseName, gradeRaw }) => ({ name: courseName, grade: gradeRaw } satisfies TakenRow)) };
}

export function intInRange(value: unknown, fallback: number, min: number, max: number) {
  const number = typeof value === "number" ? value : typeof value === "string" ? Number(value) : NaN;
  return Number.isInteger(number) ? Math.min(max, Math.max(min, number)) : fallback;
}


export function getCatalog() {
  return catalogCache ??= buildCatalog();
}

export type TakenCourses = Awaited<ReturnType<typeof readTakenCourses>>;

// What step one hands to step two, signed so the client cannot edit it.
// mode / modeReason say whether the new goal extends the current path (then current, the checked
// summary of it, is signed along) or replaces it; skills are the new skills only when extending.
export type StageOnePayload = {
  goal: string; user: string; skills: PathSkill[]; questions: SkillQuestion[]; usage: TokenUsage[];
  mode: PathMode; modeReason: string; current?: CurrentPath;
  // 本校 and the 納入外校課程 switch: signed so step two uses what step one was asked with.
  homeSchool: School; includeOther: boolean;
};

export function forcedModeFrom(value: unknown): PathMode | undefined {
  return value === "extend" || value === "replace" ? value : undefined;
}

// The client's description of the path on screen, checked against the catalog. Returns undefined
// when none was sent, a response when it is invalid.
export function readCurrentPath(value: unknown, courses: Map<string, CatalogCourse>) {
  if (value === undefined || value === null) return undefined;
  const checked = sanitizeCurrentPath(value, (id) => courses.has(id));
  return checked.ok ? checked.current : NextResponse.json({ error: checked.error, code: "CURRENT_PATH_INVALID" }, { status: 400 });
}

export function signingSecret() {
  return "learning-path-stage-one:" + env.OPENAI_API_KEY;
}

// The combined route can call both models when the student has no first-stage token.
export async function parseGoalRequest(request: Request, allowCombined = false) {
  const fail = (payload: Record<string, unknown>, status: number) => ({ ok: false as const, response: NextResponse.json(payload, { status }) });
  const user = await getCurrentPasswordUser();
  if (!user) return fail({ error: "請先登入再產生 AI 學習路徑。" }, 401);
  const value = await request.json().catch(() => null);
  const body = value && typeof value === "object" ? value as Record<string, unknown> : {};
  const goal = typeof body.goal === "string" ? body.goal.normalize("NFKC").trim() : "";
  if (goal.length < 2 || goal.length > 300) return fail({ error: "請用 2 到 300 字描述你想學會什麼。" }, 400);
  // "school" is the student's home school; both NCCU and NTHU are supported, NCCU when omitted.
  if (body.school !== undefined && body.school !== null && !parseSchool(body.school)) {
    return fail({ error: "本校只能是政大（NCCU）或清大（NTHU）。", code: "SCHOOL_NOT_SUPPORTED" }, 400);
  }
  const homeSchool = parseSchool(body.school) ?? DEFAULT_HOME_SCHOOL;
  const includeOther = parseIncludeOther(body.includeOtherSchool);
  if (!env.OPENAI_API_KEY) {
    return fail({ error: "AI 學習路徑尚未設定 OPENAI_API_KEY，請在 .dev.vars 或 Worker secret 加上金鑰。", code: "AI_NOT_CONFIGURED" }, 503);
  }
  const cost = allowCombined && body.skillsToken === undefined ? 2 : 1;
  const limited = await enforceRateLimit(env.DB, request, "ai", user.id, cost);
  if (limited) return { ok: false as const, response: limited };
  return { ok: true as const, body, goal, homeSchool, includeOther, userId: user.id };
}

// Stage one: goal + what the student has taken -> skills with levels, plus the questions worth asking.
export async function runStageOne(goal: string, taken: TakenCourses, signal: AbortSignal, usage: TokenUsage[], options: { current?: CurrentPath; forcedMode?: PathMode } = {}) {
  const background = describeBackground(formatTakenBackground(taken.completed));
  const { current, forcedMode } = options;
  // Forced replace ignores the current path entirely, so the model never sees it.
  const showCurrent = current && forcedMode !== "replace";
  const { courses } = getCatalog();
  const input = "學習目標：" + goal + (background ? "\n" + background : "")
    + (showCurrent ? "\n\n" + describeCurrentPath(current, (id) => courses.get(id)?.titleZh ?? id) : "");
  return validateStageOne(
    await requestStructured("skills", skillPlanInstructions + (showCurrent ? "\n" + currentPathInstructions(forcedMode) : ""), input, "learning_path_skills", skillPlanSchema, signal, usage),
    taken.completed.length > 0,
    { current: Boolean(current), existing: current?.skills, forcedMode: current ? forcedMode : undefined },
  );
}

export function summarizeUsage(usage: readonly TokenUsage[]) {
  return {
    calls: usage,
    inputTokens: usage.reduce((sum, item) => sum + item.input, 0),
    outputTokens: usage.reduce((sum, item) => sum + item.output, 0),
  };
}

export function upstreamResponse(error: unknown) {
  if (error instanceof UpstreamError) return NextResponse.json({ error: error.message, code: error.code, upstreamStatus: error.status }, { status: 502 });
  if (error instanceof Error && error.name === "TimeoutError") return NextResponse.json({ error: "AI 回應逾時，請稍後再試。" }, { status: 504 });
  return null;
}
