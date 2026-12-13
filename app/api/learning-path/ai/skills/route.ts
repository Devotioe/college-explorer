import { NextResponse } from "next/server";
import { signToken } from "../../../../../lib/ai-learning-path-token";
import { getCatalog, parseGoalRequest, readTakenCourses, runStageOne, signingSecret, summarizeUsage, upstreamResponse, type StageOnePayload, type TokenUsage } from "../shared";

// Step one of the AI learning path: goal -> skills with levels, plus the few questions worth asking
// when the transcript cannot settle a skill's level. The signed token goes back with the answers to
// the main endpoint, so stage one is not run twice.
export async function POST(request: Request) {
  const parsed = await parseGoalRequest(request);
  if (!parsed.ok) return parsed.response;
  const { goal } = parsed;
  const taken = await readTakenCourses(getCatalog().courses);
  const usage: TokenUsage[] = [];
  try {
    const { skills, questions } = await runStageOne(goal, taken, AbortSignal.timeout(120_000), usage);
    if (!skills.length) return NextResponse.json({ error: "AI 無法從這個目標拆出能力，請換個說法再試。" }, { status: 422 });
    const payload: StageOnePayload = { goal, user: taken.userId, skills, questions, usage };
    return NextResponse.json({
      goal, skills, questions, token: await signToken(payload, signingSecret()),
      usage: summarizeUsage(usage), transcript: { signedIn: taken.signedIn, rows: taken.rows },
    });
  } catch (error) {
    const response = upstreamResponse(error);
    if (response) return response;
    throw error;
  }
}
