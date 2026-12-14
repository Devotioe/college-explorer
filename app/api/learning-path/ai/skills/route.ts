import { NextResponse } from "next/server";
import { signToken } from "../../../../../lib/ai-learning-path-token";
import { forcedModeFrom, getCatalog, parseGoalRequest, readCurrentPath, readTakenCourses, runStageOne, signingSecret, summarizeUsage, upstreamResponse, type StageOnePayload, type TokenUsage } from "../shared";

// Step one of the AI learning path: goal -> skills with levels, plus the few questions worth asking
// when the transcript cannot settle a skill's level. The signed token goes back with the answers to
// the main endpoint, so stage one is not run twice.
export async function POST(request: Request) {
  const parsed = await parseGoalRequest(request);
  if (!parsed.ok) return parsed.response;
  const { goal, body, homeSchool, includeOther, userId } = parsed;
  const { courses } = getCatalog();
  const current = readCurrentPath(body.current, courses);
  if (current instanceof NextResponse) return current;
  const forcedMode = forcedModeFrom(body.mode);
  const taken = await readTakenCourses(courses, userId);
  const usage: TokenUsage[] = [];
  try {
    const signal = AbortSignal.any([request.signal, AbortSignal.timeout(120_000)]);
    const { skills, questions, mode, modeReason } = await runStageOne(goal, taken, signal, usage, { current, forcedMode });
    if (!skills.length) return NextResponse.json({ error: "AI 無法從這個目標拆出能力，請換個說法再試。" }, { status: 422 });
    const payload: StageOnePayload = { goal, user: userId, skills, questions, usage, mode, modeReason, homeSchool, includeOther, ...(mode === "extend" && current ? { current } : {}) };
    return NextResponse.json({
      goal, skills, questions, mode, modeReason, homeSchool, includeOther, token: await signToken(payload, signingSecret()),
      usage: summarizeUsage(usage), transcript: { signedIn: taken.signedIn, rows: taken.rows },
    });
  } catch (error) {
    const response = upstreamResponse(error);
    if (response) return response;
    throw error;
  }
}
