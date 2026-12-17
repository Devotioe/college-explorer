import { NextResponse } from "next/server";
import {
  DEFAULT_CREDIT_CAP, MAX_ALTERNATIVES, collectCandidates, courseSelectionInstructions, courseSelectionSchema, inferOfferingTerm,
  nextAcademicTerm, parsePlanTerm, planTerms, prerequisiteTitles, scheduleLearningPath,
  applyAnswers, describeCurrentPath, extendLearningPath, extendSelectionInstructions, mergeSkills, schoolSelectionInstructions, titleKey, validateCourseSelection, validateCourseSelectionComment,
  type CurrentPath, type PathAlternative, type PathCourse, type PathMode, type PathSkill,
} from "../../../../lib/ai-learning-path";
import {
  buildBanList, buildTextStats, clusterSimilarCourses, courseGoalText, dropBannedCourses, mergePresetAlternatives, parseCourseTitle, planCandidateSlots, type GroupCourse, type TextStats,
} from "../../../../lib/ai-learning-path-groups";
import { reconcileLayout } from "../../../../lib/ai-learning-path-layout";
import { inSchoolScope, schoolNames, otherSchool, schoolScope, schoolWeight, parseSchool, type School } from "../../../../lib/home-school";
import { skipFoundationCandidates } from "../../../../lib/ai-learning-path-profile";
import { verifyToken } from "../../../../lib/ai-learning-path-token";
import { recommendCourses } from "../../../../lib/course-recommendations";
import {
  forcedModeFrom, getCatalog, intInRange, parseGoalRequest, readCurrentPath, readTakenCourses, requestStructured, runStageOne, signingSecret, summarizeUsage, upstreamResponse,
  type CatalogCourse, type StageOnePayload, type TokenUsage,
} from "./shared";

// Text statistics for the similarity check, one per set of schools (NCCU-only paths keep their old numbers).
const goalStatsByScope = new Map<string, TextStats>();

export async function POST(request: Request) {
  const parsed = await parseGoalRequest(request, true);
  if (!parsed.ok) return parsed.response;
  const { body, goal, userId } = parsed;
  let homeSchool: School = parsed.homeSchool;
  let includeOther = parsed.includeOther;
  const semesters = intInRange(body.semesters, 4, 1, 8);
  const creditCap = intInRange(body.creditCap, DEFAULT_CREDIT_CAP, 2, 25);
  const start = typeof body.startTerm === "string" && parsePlanTerm(body.startTerm) || nextAcademicTerm(new Date());

  const { courses, index } = getCatalog();
  const taken = await readTakenCourses(courses, userId);
  const isTaken = (course: CatalogCourse) => taken.ids.has(course.id) || taken.titles.has(titleKey(course.title));
  // Without a token (a direct API call) the current path comes from the body; with one, from the token.
  const bodyCurrent = body.skillsToken === undefined ? readCurrentPath(body.current, courses) : undefined;
  if (bodyCurrent instanceof NextResponse) return bodyCurrent;
  const signal = AbortSignal.any([request.signal, AbortSignal.timeout(150_000)]);
  const usage: TokenUsage[] = [];

  try {
    // Step A: the skills with their levels come from step one. The client sends back the signed token
    // it got there plus the answers; without a token (a direct API call) step one runs here, unanswered.
    let skills: PathSkill[];
    let applied: ReturnType<typeof applyAnswers>["applied"] = [];
    let mode: PathMode = "replace";
    let modeReason = "";
    let current: CurrentPath | undefined;
    if (body.skillsToken === undefined) {
      const stageOne = await runStageOne(goal, taken, signal, usage, { current: bodyCurrent, forcedMode: forcedModeFrom(body.mode) });
      ({ skills, mode, modeReason } = stageOne);
      if (mode === "extend") current = bodyCurrent;
    } else {
      const stageOne = await verifyToken<StageOnePayload>(body.skillsToken, signingSecret());
      if (!stageOne || stageOne.goal !== goal || stageOne.user !== userId) {
        return NextResponse.json({ error: "上一步的分析已過期或和目前的目標不符，請重新產生。", code: "STAGE_ONE_INVALID" }, { status: 400 });
      }
      usage.push(...stageOne.usage);
      ({ skills, applied } = applyAnswers(stageOne.skills, stageOne.questions, body.answers));
      ({ mode, modeReason } = stageOne);
      homeSchool = parseSchool(stageOne.homeSchool) ?? homeSchool;
      includeOther = stageOne.includeOther === true;
      if (mode === "extend") current = stageOne.current;
      if (mode === "extend" && !current) return NextResponse.json({ error: "上一步的分析已過期，請重新產生。", code: "STAGE_ONE_INVALID" }, { status: 400 });
    }
    // Extend: the courses already on the path are fixed, so they are not candidates and the new
    // courses may depend on them. "skills" below are the new skills; allSkills is what the path ends up with.
    const fixedIds = new Set(current ? [...Object.values(current.layout.terms).flat(), ...current.layout.overflow] : []);
    const fixedTitles = new Set([...fixedIds].map((id) => titleKey(courses.get(id)?.titleZh ?? "")));
    // Only the home school's courses are candidates, plus the other school's when 納入外校課程 is on.
    const scope = schoolScope(homeSchool, includeOther);
    const pool = index.filter(({ course }) => inSchoolScope(course, scope));
    const takenIndex = pool.filter(({ course }) => isTaken(course));
    const available = pool.filter(({ course }) => !isTaken(course) && !fixedIds.has(course.id) && !fixedTitles.has(titleKey(course.title)));
    const homeName = schoolNames[homeSchool];
    const otherName = schoolNames[otherSchool(homeSchool)];
    const allSkills = current ? mergeSkills(current.skills, skills) : skills;
    if (!skills.length) return NextResponse.json({ error: "AI 無法從這個目標拆出能力，請換個說法再試。" }, { status: 422 });

    // Step B: deterministic retrieval with the existing course index. Foundation courses are skipped
    // for skills the student already has a base in.
    const retrieved = collectCandidates(skills, courses, (query) => recommendCourses(query, available), { weight: (course) => schoolWeight(course, homeSchool) });
    if (!retrieved.length) return NextResponse.json({ error: current ? "找不到可以新增的相關" + homeName + (includeOther ? "或" + otherName : "") + "課程（可能都已在路徑中或已修過）。" : "找不到和這個目標相關、而且你還沒修過的" + homeName + (includeOther ? "或" + otherName : "") + "課程。", skills }, { status: 404 });
    const leveled = skipFoundationCandidates(retrieved, skills);

    // Ban list, before the model runs: courses equivalent to one the student took (similar title and
    // agreeing goals/topics) leave the candidate set entirely, so the model cannot select them.
    const toGroupCourse = (course: CatalogCourse): GroupCourse => ({
      id: course.id, title: course.titleZh, goals: course.objectives, description: course.description, program: course.level, topics: course.topics,
    });
    const goalStatsFor = (schools: readonly School[]) => {
      const key = schools.join("+");
      let stats = goalStatsByScope.get(key);
      if (!stats) {
        stats = buildTextStats([...courses.values()].filter((course) => inSchoolScope(course, schools))
          .map((course) => courseGoalText({ goals: course.objectives, description: course.description })));
        goalStatsByScope.set(key, stats);
      }
      return stats;
    };
    const takenCourseIds = new Set(takenIndex.map(({ course }) => course.id));
    const clusters = clusterSimilarCourses([...leveled.map(({ course }) => toGroupCourse(course)), ...takenIndex.map(({ course }) => toGroupCourse(course))], goalStatsFor(scope));
    const titleOf = (id: string) => courses.get(id)?.titleZh ?? id;
    const banList = buildBanList(leveled.map(({ course }) => course.id), takenCourseIds, clusters.pairs);
    const bannedIds = new Set(banList.keys());
    const candidates = leveled.filter(({ course }) => !bannedIds.has(course.id));
    const skipped = [...banList.values()].map(({ id, kind, takenIds }) => ({ id, title: titleOf(id), takenTitles: takenIds.map(titleOf), kind }));
    if (!candidates.length) {
      return NextResponse.json({ error: current ? "這次要加的內容，相關課程都已在路徑中或你已經修過了。" : "這條路徑需要的主要課程你都已經修過了。", code: "ALREADY_SATISFIED", skills, skipped }, { status: 422 });
    }
    // Similar candidates become one slot; unclear title matches are passed on as hints with goals.
    const planned = planCandidateSlots(candidates.map(({ course }) => course.id), clusters);
    const { hints } = planned;
    // Within a slot of look-alikes the home school's course is the one on the path; the other school's are alternatives.
    const slots = planned.slots.map((slot) => {
      const members = [slot.id, ...slot.alternatives];
      const home = members.filter((id) => parseSchool(courses.get(id)?.school) === homeSchool);
      const ordered = [...home, ...members.filter((id) => !home.includes(id))];
      return { id: ordered[0], alternatives: ordered.slice(1) };
    });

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
      id: course.id, ...(includeOther ? { school: schoolNames[parseSchool(course.school) ?? "NCCU"] } : {}), title: course.titleZh, credits: course.credits, topics: course.topics,
      // NCCU lists real prerequisites; NTHU's field is mostly enrolment restrictions (限…系所), so it is labelled as such.
      ...(course.prerequisites && course.prerequisites !== "無先修設定" ? { [course.school === "NTHU" ? "enrollment_notes" : "prerequisites"]: course.prerequisites.slice(0, 120) } : {}),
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
    const rawSelection = await requestStructured("select", courseSelectionInstructions + (includeOther ? "\n" + schoolSelectionInstructions(homeName, otherName) : "") + (current ? "\n" + extendSelectionInstructions : ""), [
      ...(current ? [describeCurrentPath(current, titleOf), "這次要在既有路徑上新增的要求："] : []),
      "學習目標：" + goal,
      ...(includeOther ? ["本校：" + homeName + "；可選外校：" + otherName] : []),
      "希望在 " + semesters + " 個學期內完成，每學期約 " + creditCap + " 學分用於這條路徑。",
      "能力清單（level 是學生目前的程度）：" + JSON.stringify(allSkills.map(({ name, priority, level, levelBasis }) => ({ name, priority, level, basis: levelBasis }))),
      ...(takenText ? [takenText] : []),
      "候選課程（每行一門 JSON）：",
      candidateText,
    ].join("\n"), "learning_path_courses", courseSelectionSchema, signal, usage);
    const comment = validateCourseSelectionComment(rawSelection);
    const modelSelection = validateCourseSelection(rawSelection, primaryIds, allSkills, alternativePool, fixedIds);
    if (!modelSelection.length) return NextResponse.json({ error: "AI 沒有挑出可用的課程，請換個說法再試。", skills }, { status: 422 });
    // Safety net: nothing banned or taken may stay, even if the model sneaks it in.
    const remaining = dropBannedCourses(mergePresetAlternatives(modelSelection, presets, MAX_ALTERNATIVES), new Set([...bannedIds, ...takenCourseIds]));
    if (!remaining.length) {
      return NextResponse.json({ error: current ? "這次要加的內容，相關課程都已在路徑中或你已經修過了。" : "這條路徑需要的主要課程你都已經修過了。", code: "ALREADY_SATISFIED", skills, skipped }, { status: 422 });
    }

    // Official prerequisites from the syllabus and numbered series ((一)->(二)->(三)) order the selected courses.
    const selectedByTitle = new Map([...fixedIds, ...remaining.map(({ courseId }) => courseId)].map((courseId) => [titleKey(courses.get(courseId)?.titleZh ?? ""), courseId]));
    const seriesByBase = new Map<string, { id: string; level: number }[]>();
    for (const id of [...fixedIds, ...remaining.map(({ courseId }) => courseId)]) {
      const course = courses.get(id);
      if (!course) continue;
      const parsedTitle = parseCourseTitle(course.titleZh);
      if (parsedTitle.level === null || parsedTitle.base.length < 2) continue;
      const key = `${course.school}:${parsedTitle.base}:${parsedTitle.lab}:${parsedTitle.tier}`;
      seriesByBase.set(key, [...(seriesByBase.get(key) ?? []), { id, level: parsedTitle.level }]);
    }
    const describeCourse = (course: CatalogCourse, extra: Set<string>) => {
      const notes: string[] = [];
      const dependsOn = extra;
      for (const title of prerequisiteTitles(course.prerequisites)) {
        const key = titleKey(title);
        const selected = selectedByTitle.get(key);
        if (selected && selected !== course.id) dependsOn.add(selected);
        else if (!taken.titles.has(key)) notes.push("官方先修：" + title + "（未排入路徑，請自行確認）");
      }
      const parsedTitle = parseCourseTitle(course.titleZh);
      if (parsedTitle.level !== null && parsedTitle.base.length >= 2) {
        const key = `${course.school}:${parsedTitle.base}:${parsedTitle.lab}:${parsedTitle.tier}`;
        const earlier = (seriesByBase.get(key) ?? []).filter((entry) => entry.id !== course.id && entry.level < parsedTitle.level!).sort((a, b) => b.level - a.level);
        if (earlier.length) dependsOn.add(earlier[0].id);
      }
      const term = inferOfferingTerm(course.offeredTerms);
      // NTHU only has one semester of offering data (115-1), so its courses count as "either" and the card says so.
      if (term === "unknown") notes.push(course.school === "NTHU" ? "清大只有單一學期的開課資料，開課學期待確認（排課時每學期都可以）" : "近年沒有開課紀錄，開課學期待確認");
      return {
        id: course.id, school: parseSchool(course.school) ?? "NCCU", code: course.code, title: course.titleZh, credits: Number(course.credits) || 0, department: course.department,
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

    const common = {
      ...(comment ? { comment } : {}),
      candidateCount: candidates.length,
      grouping: {
        slots: slots.length, preGrouped: slots.reduce((sum, { alternatives }) => sum + alternatives.length, 0), hinted: hints.size,
        banned: skipped.length, foundationSkipped: retrieved.length - leveled.length,
      },
      skipped: skipped.map(({ title, takenTitles, kind }) => ({ title, takenTitles, kind })),
      answers: applied,
      usage: summarizeUsage(usage),
      transcript: { signedIn: taken.signedIn, rows: taken.rows, excludedCourses: takenIndex.length },
      mode, modeReason,
    };
    if (current) {
      const terms = planTerms(parsePlanTerm(current.startTerm) ?? start, semesters);
      const fixedCourses: PathCourse[] = [...fixedIds].map((id) => ({
        ...describeCourse(courses.get(id)!, new Set()), dependsOn: [], skill: "", reason: "", orderReason: "", priority: 2, alternatives: [],
      }));
      const layout = reconcileLayout(current.layout, fixedCourses, terms)!;
      const extended = extendLearningPath(fixedCourses, layout, pathCourses, terms, creditCap);
      const overflowed = new Set(extended.overflow.map(({ id }) => id));
      return NextResponse.json({
        ...common, goal: (current.goal + "；" + goal).slice(0, 300), school: homeSchool, homeSchool, includeOtherSchool: includeOther, startTerm: terms[0].term, semesters, creditCap, skills: allSkills, courses: pathCourses,
        extension: {
          baseCourseIds: fixedCourses.map(({ id }) => id), layout: extended.layout, notes: extended.notes,
          addedCount: pathCourses.length, overflowCount: overflowed.size,
          overflow: extended.overflow.map(({ id, overflowReason, explanation }) => ({ id, overflowReason, explanation })),
        },
      });
    }
    const terms = planTerms(start, semesters);
    return NextResponse.json({
      ...common, goal, school: homeSchool, homeSchool, includeOtherSchool: includeOther, startTerm: terms[0].term, semesters, creditCap, skills, courses: pathCourses,
      plan: scheduleLearningPath(pathCourses, terms, creditCap),
    });
  } catch (error) {
    const response = upstreamResponse(error);
    if (response) return response;
    throw error;
  }
}
