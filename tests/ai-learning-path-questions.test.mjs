import assert from "node:assert/strict";
import test from "node:test";
import { MAX_QUESTIONS, applyAnswers, validateStageOne } from "../lib/ai-learning-path.ts";
import { signToken, verifyToken } from "../lib/ai-learning-path-token.ts";

const skill = (name, confident, level = "入門") => ({ name, keywords: [name + "課"], priority: 1, current_level: level, level_basis: "依據", level_confident: confident });
const question = (skillName, extra = {}) => ({
  skill: skillName, question: "你做過什麼？",
  options: [{ label: "沒接觸過", level: "入門" }, { label: "做過小作品", level: "有基礎" }, { label: "能獨立完成", level: "進階" }], ...extra,
});

test("questions are kept only for skills that are not confident, one per skill, with 2 to 4 valid options", () => {
  const value = {
    skills: [skill("程式", false), skill("統計", true, "有基礎"), skill("設計", false)],
    questions: [
      question("程式"), question("程式"), question("統計"), question("不存在"),
      question("設計", { options: [{ label: "只有一個", level: "入門" }] }),
      question("設計", { question: " ", }),
    ],
  };
  const { skills, questions } = validateStageOne(value, true);
  assert.deepEqual(skills.map(({ confident }) => confident), [false, true, false]);
  assert.deepEqual(questions.map(({ id, skill: name }) => [id, name]), [["q1", "程式"]]);
  assert.equal(questions[0].options.length, 3);
});

test("no transcript means no skill is confident, so every skill may be asked about", () => {
  const { skills, questions } = validateStageOne({ skills: [skill("程式", true, "進階")], questions: [question("程式")] }, false);
  assert.equal(skills[0].confident, false);
  assert.equal(questions.length, 1);
});

test("options are deduplicated, capped at four, and bad levels are dropped; questions are capped", () => {
  const options = [
    { label: "A", level: "入門" }, { label: "A", level: "進階" }, { label: "B", level: "大師" }, { label: "C", level: "有基礎" },
    { label: "D", level: "進階" }, { label: "E", level: "進階" }, { label: "F", level: "進階" },
  ];
  const many = Array.from({ length: 8 }, (_, index) => "能力" + index);
  const { questions } = validateStageOne({ skills: many.map((name) => skill(name, false)), questions: many.map((name) => question(name, { options })) }, true);
  assert.equal(questions.length, MAX_QUESTIONS);
  assert.deepEqual(questions[0].options.map(({ label }) => label), ["A", "C", "D", "E"]);
  assert.equal(validateStageOne(null, true).questions.length, 0);
});

test("answers set levels, skipped or invalid answers change nothing, and the transcript wins", () => {
  const { skills, questions } = validateStageOne({
    skills: [skill("程式", false), skill("設計", false), skill("統計", false)],
    questions: [question("程式"), question("設計"), question("統計")],
  }, true);
  const result = applyAnswers(skills, questions, { q1: 1, q2: 7, q3: "1", q9: 0 });
  assert.deepEqual(result.skills.map(({ level }) => level), ["有基礎", "入門", "入門"]);
  assert.equal(result.skills[0].levelBasis, "你的回答：「做過小作品」");
  assert.equal(result.skills[1].levelBasis, "依據");
  assert.deepEqual(result.applied, [{ skill: "程式", question: "你做過什麼？", answer: "做過小作品", level: "有基礎" }]);
  assert.equal(applyAnswers(skills, questions, null).applied.length, 0);
  // a skill the transcript settled keeps its level even if an answer points at it
  const confident = skills.map((item) => item.name === "程式" ? { ...item, confident: true } : item);
  assert.equal(applyAnswers(confident, questions, { q1: 2 }).skills[0].level, "入門");
});

test("a signed token verifies, and fails when edited, signed with another secret, or expired", async () => {
  const token = await signToken({ goal: "做 app", skills: [{ name: "程式" }] }, "secret-a", 1_000, 60_000);
  assert.equal((await verifyToken(token, "secret-a", 2_000))?.goal, "做 app");
  assert.equal(await verifyToken(token, "secret-b", 2_000), null);
  assert.equal(await verifyToken(token, "secret-a", 61_001), null);
  const [body, signature] = token.split(".");
  const forged = btoa(JSON.stringify({ goal: "other", exp: 99_999_999 })).replace(/=+$/u, "");
  assert.equal(await verifyToken(forged + "." + signature, "secret-a", 2_000), null);
  assert.equal(await verifyToken(body + "x." + signature, "secret-a", 2_000), null);
  for (const bad of [undefined, null, 5, "", "abc", "a.b.c", body]) assert.equal(await verifyToken(bad, "secret-a", 2_000), null);
});

test("question text gets its Chinese punctuation back", () => {
  const { questions } = validateStageOne({
    skills: [skill("程式", false)],
    questions: [{ skill: "程式", question: "你用過 Python 3.11 嗎?還是 C(語言), 做過什麼?", options: [{ label: "沒有(完全沒)", level: "入門" }, { label: "有, 寫過", level: "有基礎" }] }],
  }, true);
  assert.equal(questions[0].question, "你用過 Python 3.11 嗎？還是 C（語言）， 做過什麼？");
  assert.deepEqual(questions[0].options.map(({ label }) => label), ["沒有（完全沒）", "有， 寫過"]);
});
