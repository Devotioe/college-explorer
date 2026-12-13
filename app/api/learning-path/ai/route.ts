import { NextResponse } from "next/server";
import {
  DEFAULT_CREDIT_CAP, MAX_ALTERNATIVES, collectCandidates, courseSelectionInstructions, courseSelectionSchema, inferOfferingTerm,
  nextNccuTerm, parsePlanTerm, planTerms, prerequisiteTitles, scheduleLearningPath,
  applyAnswers, titleKey, validateCourseSelection, type PathAlternative, type PathCourse, type PathSkill,
} from "../../../../lib/ai-learning-path";
import {
  buildBanList, buildTextStats, clusterSimilarCourses, courseGoalText, dropBannedCourses, mergePresetAlternatives, planCandidateSlots, type GroupCourse, type TextStats,
} from "../../../../lib/ai-learning-path-groups";
import { skipFoundationCandidates } from "../../../../lib/ai-learning-path-profile";
import { verifyToken } from "../../../../lib/ai-learning-path-token";
import { recommendCourses } from "../../../../lib/course-recommendations";
import {
  getCatalog, intInRange, parseGoalRequest, readTakenCourses, requestStructured, runStageOne, signingSecret, summarizeUsage, upstreamResponse,
  type CatalogCourse, type StageOnePayload, type TokenUsage,
} from "./shared";

let goalStats: TextStats | undefined;

export async function POST(request: Request) {
  const parsed = await parseGoalRequest(request);
  if (!parsed.ok) return parsed.response;
  const { body, goal } = parsed;
  const semesters = intInRange(body.semesters, 4, 1, 8);
  const creditCap = intInRange(body.creditCap, DEFAULT_CREDIT_CAP, 2, 25);
  const start = typeof body.startTerm === "string" && parsePlanTerm(body.startTerm) || nextNccuTerm(new Date());

  const { courses, index } = getCatalog();
  const taken = await readTakenCourses(courses);
  const isTaken = (course: CatalogCourse) => taken.ids.has(course.id) || taken.titles.has(titleKey(course.title));
  const available = index.filter(({ course }) => !isTaken(course));
  const takenIndex = index.filter(({ course }) => isTaken(course));
  const signal = AbortSignal.timeout(150_000);
  const usage: TokenUsage[] = [];

  try {
    // Step A: the skills with their levels come from step one. The client sends back the signed token
    // it got there plus the answers; without a token (a direct API call) step one runs here, unanswered.
    let skills: PathSkill[];
    let applied: ReturnType<typeof applyAnswers>["applied"] = [];
    if (body.skillsToken === undefined) {
      skills = (await runStageOne(goal, taken, signal, usage)).skills;
    } else {
      const stageOne = await verifyToken<StageOnePayload>(body.skillsToken, signingSecret());
      if (!stageOne || stageOne.goal !== goal || stageOne.user !== taken.userId) {
        return NextResponse.json({ error: "上一步的分析已過期或和目前的目標不符，請重新產生。", code: "STAGE_ONE_INVALID" }, { status: 400 });
      }
      usage.push(...stageOne.usage);
      ({ skills, applied } = applyAnswers(stageOne.skills, stageOne.questions, body.answers));
    }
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
      answers: applied,
      usage: summarizeUsage(usage),
      transcript: { signedIn: taken.signedIn, rows: taken.rows, excludedCourses: index.length - available.length },
    });
  } catch (error) {
    const response = upstreamResponse(error);
    if (response) return response;
    throw error;
  }
}
