// Per-stage model settings for the AI learning path. No imports, so the node tests can load it.

export type Stage = "skills" | "select";
export const REASONING_EFFORTS = ["minimal", "low", "medium", "high"] as const;
export type ReasoningEffort = (typeof REASONING_EFFORTS)[number];
export const DEFAULT_MODEL = "gpt-4.1-mini";

export type StageSettings = { model: string; reasoning?: ReasoningEffort; maxOutputTokens?: number };
export type ModelEnv = {
  OPENAI_LEARNING_PATH_MODEL?: string;
  OPENAI_LEARNING_PATH_SKILLS_MODEL?: string;
  OPENAI_LEARNING_PATH_SELECT_MODEL?: string;
  OPENAI_LEARNING_PATH_SKILLS_REASONING?: string;
  OPENAI_LEARNING_PATH_SELECT_REASONING?: string;
};

const clean = (value: string | undefined) => (value ?? "").trim();

// Reasoning models: gpt-5 and newer, and the o-series (o1, o3, o4-mini ...). Their reasoning tokens
// count against max_output_tokens, and they reject "temperature".
export function supportsReasoning(model: string) {
  const name = model.toLowerCase().replace(/^[a-z]+\//u, "");
  return /^gpt-[5-9]/u.test(name) || /^o\d/u.test(name);
}

export function parseEffort(value: string | undefined): ReasoningEffort | undefined {
  const effort = clean(value).toLowerCase();
  return REASONING_EFFORTS.find((candidate) => candidate === effort);
}

// Stage model -> shared model -> gpt-4.1-mini. The reasoning effort is only used when it is set and
// the chosen model supports reasoning.
export function stageSettings(env: ModelEnv, stage: Stage): StageSettings {
  const stageModel = clean(stage === "skills" ? env.OPENAI_LEARNING_PATH_SKILLS_MODEL : env.OPENAI_LEARNING_PATH_SELECT_MODEL);
  const model = stageModel || clean(env.OPENAI_LEARNING_PATH_MODEL) || DEFAULT_MODEL;
  const effort = parseEffort(stage === "skills" ? env.OPENAI_LEARNING_PATH_SKILLS_REASONING : env.OPENAI_LEARNING_PATH_SELECT_REASONING);
  const reasoning = effort && supportsReasoning(model) ? effort : undefined;
  // Leave room for reasoning tokens plus the JSON answer, so the answer is not cut off.
  const maxOutputTokens = reasoning ? (stage === "skills" ? 8000 : 20000) : supportsReasoning(model) ? (stage === "skills" ? 6000 : 16000) : undefined;
  return { model, ...(reasoning ? { reasoning } : {}), ...(maxOutputTokens ? { maxOutputTokens } : {}) };
}

export type ResponseOutcome = "ok" | "incomplete" | "refused" | "empty";

// Reads a Responses API payload: the JSON text, or why there is none.
export function readStructuredOutput(payload: unknown): { outcome: ResponseOutcome; text: string | null; reason?: string } {
  const response = payload as {
    status?: string; incomplete_details?: { reason?: string };
    output?: Array<{ type?: string; content?: Array<{ type?: string; text?: string; refusal?: string }> }>;
  } | null;
  if (response?.status === "incomplete") return { outcome: "incomplete", text: null, reason: response.incomplete_details?.reason };
  for (const item of response?.output ?? []) {
    for (const content of item.content ?? []) {
      if (content.type === "refusal") return { outcome: "refused", text: null };
      if (content.type === "output_text" && content.text) return { outcome: "ok", text: content.text };
    }
  }
  return { outcome: "empty", text: null };
}
