import assert from "node:assert/strict";
import test from "node:test";
import { parseEffort, readStructuredOutput, stageSettings, supportsReasoning } from "../lib/ai-learning-path-models.ts";

test("model falls back from the stage variable to the shared one to gpt-4.1-mini", () => {
  assert.equal(stageSettings({}, "skills").model, "gpt-4.1-mini");
  assert.equal(stageSettings({ OPENAI_LEARNING_PATH_MODEL: "gpt-4.1" }, "select").model, "gpt-4.1");
  const env = { OPENAI_LEARNING_PATH_MODEL: "gpt-4.1", OPENAI_LEARNING_PATH_SKILLS_MODEL: "gpt-4.1-mini", OPENAI_LEARNING_PATH_SELECT_MODEL: "gpt-5-mini" };
  assert.equal(stageSettings(env, "skills").model, "gpt-4.1-mini");
  assert.equal(stageSettings(env, "select").model, "gpt-5-mini");
  assert.equal(stageSettings({ OPENAI_LEARNING_PATH_SELECT_MODEL: "  " }, "select").model, "gpt-4.1-mini");
});

test("reasoning support is detected for gpt-5+ and the o-series only", () => {
  for (const model of ["gpt-5", "gpt-5-mini", "gpt-5.1", "o3", "o4-mini", "o1-mini", "openai/gpt-5-mini"]) assert.equal(supportsReasoning(model), true, model);
  for (const model of ["gpt-4.1-mini", "gpt-4o", "gpt-4.1", "chatgpt-4o-latest"]) assert.equal(supportsReasoning(model), false, model);
});

test("effort is only sent when set, valid and supported by the model", () => {
  assert.equal(parseEffort(" Low "), "low");
  assert.equal(parseEffort("extreme"), undefined);
  assert.equal(parseEffort(undefined), undefined);
  assert.equal(stageSettings({ OPENAI_LEARNING_PATH_SELECT_MODEL: "gpt-5-mini", OPENAI_LEARNING_PATH_SELECT_REASONING: "low" }, "select").reasoning, "low");
  assert.equal(stageSettings({ OPENAI_LEARNING_PATH_SELECT_MODEL: "gpt-4.1-mini", OPENAI_LEARNING_PATH_SELECT_REASONING: "low" }, "select").reasoning, undefined);
  assert.equal(stageSettings({ OPENAI_LEARNING_PATH_SELECT_MODEL: "gpt-5-mini", OPENAI_LEARNING_PATH_SELECT_REASONING: "huge" }, "select").reasoning, undefined);
  assert.equal(stageSettings({ OPENAI_LEARNING_PATH_SELECT_MODEL: "gpt-5-mini" }, "select").reasoning, undefined);
  // stage efforts are independent
  const env = { OPENAI_LEARNING_PATH_SKILLS_MODEL: "gpt-5-mini", OPENAI_LEARNING_PATH_SELECT_MODEL: "gpt-5-mini", OPENAI_LEARNING_PATH_SKILLS_REASONING: "minimal" };
  assert.equal(stageSettings(env, "skills").reasoning, "minimal");
  assert.equal(stageSettings(env, "select").reasoning, undefined);
});

test("reasoning models get an output token budget, others keep the API default", () => {
  assert.equal(stageSettings({}, "select").maxOutputTokens, undefined);
  assert.ok(stageSettings({ OPENAI_LEARNING_PATH_SELECT_MODEL: "gpt-5-mini" }, "select").maxOutputTokens >= 16000);
  assert.ok(stageSettings({ OPENAI_LEARNING_PATH_SKILLS_MODEL: "o4-mini" }, "skills").maxOutputTokens >= 6000);
  assert.ok(stageSettings({ OPENAI_LEARNING_PATH_SELECT_MODEL: "gpt-5-mini" }, "select").maxOutputTokens > stageSettings({ OPENAI_LEARNING_PATH_SKILLS_MODEL: "gpt-5-mini" }, "skills").maxOutputTokens);
});

test("responses: text, incomplete, refusal and empty", () => {
  const text = (value) => ({ status: "completed", output: [{ type: "message", content: [{ type: "output_text", text: value }] }] });
  assert.deepEqual(readStructuredOutput(text('{"a":1}')), { outcome: "ok", text: '{"a":1}' });
  assert.deepEqual(readStructuredOutput({ status: "incomplete", incomplete_details: { reason: "max_output_tokens" }, output: [] }), { outcome: "incomplete", text: null, reason: "max_output_tokens" });
  assert.equal(readStructuredOutput({ output: [{ content: [{ type: "refusal", refusal: "no" }] }] }).outcome, "refused");
  assert.equal(readStructuredOutput({ output: [{ type: "reasoning" }] }).outcome, "empty");
  assert.equal(readStructuredOutput(null).outcome, "empty");
  // reasoning items come before the message
  assert.equal(readStructuredOutput({ output: [{ type: "reasoning", content: [] }, ...text("{}").output] }).text, "{}");
});
