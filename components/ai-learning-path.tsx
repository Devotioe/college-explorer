"use client";

import {
  DndContext, DragOverlay, KeyboardSensor, PointerSensor, closestCorners, pointerWithin, useDroppable, useSensor, useSensors,
  type Announcements, type CollisionDetection, type DragEndEvent, type DragOverEvent, type DragStartEvent,
} from "@dnd-kit/core";
import { SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { GripVertical, Loader2, RotateCcw, Sparkles, Trash2, TriangleAlert } from "lucide-react";
import { useEffect, useMemo, useState, type CSSProperties, type FormEvent, type ReactNode } from "react";
import {
  DEFAULT_CREDIT_CAP, parsePlanTerm, planTerms, scheduleLearningPath, termKindLabels, type PathAlternative, type PathCourse, type PathMode, type PathSkill, type SkillAnswers, type SkillQuestion,
} from "../lib/ai-learning-path";
import { profileHref } from "../lib/profile-records";
import { courseSchool, otherSchool, schoolBadge, schoolNames, type School } from "../lib/home-school";
import { applySwaps, swapAlternative, type SwapStep } from "../lib/ai-learning-path-alternatives";
import { savedSnapshot, type SavedPathMeta } from "../lib/ai-learning-path-saved";
import { Button } from "./ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "./ui/dialog";
import {
  OVERFLOW_ID, findContainer, layoutFromPlan, moveCourse, reconcileLayout, replaceInLayout, validateLayout, type PathLayout, type PathWarning,
} from "../lib/ai-learning-path-layout";

type AiPathResult = {
  goal: string;
  startTerm: string;
  semesters: number;
  creditCap: number;
  skills: PathSkill[];
  courses: PathCourse[];
  comment?: string;
  candidateCount: number;
  // The school settings the path was generated with (paths saved before they existed have neither: NCCU only).
  homeSchool?: School;
  includeOtherSchool?: boolean;
  transcript: { signedIn: boolean; rows: number; excludedCourses: number };
  // Courses left out because the student took them or took an equivalent one (older saved results call this satisfiedGroups).
  skipped?: { title: string; takenTitles: string[] }[];
  satisfiedGroups?: { title: string; takenTitles: string[] }[];
  // The questions the student answered for this path (older saved results may carry a retired "questionnaire" field instead).
  answers?: { skill: string; question: string; answer: string; level: string }[];
};
// Step one's reply: the skills, the questions worth asking and the signed token to send back.
type StageOneReply = { skills: PathSkill[]; questions: SkillQuestion[]; token: string };
// The path that was on screen when 產生 was pressed (what extend mode builds on), and the request that
// started a run. Kept so the other mode can be tried on the same starting point.
type RunBase = { result: AiPathResult; manualLayout: PathLayout | null; swaps: SwapStep[]; saved: SavedLink | null; layout: PathLayout };
type RunContext = { prompt: string; base: RunBase | null; forced?: PathMode; semesters: number; creditCap: number; homeSchool: School; includeOther: boolean };
// What the AI decided when a path was already on screen.
type Decision = { mode: PathMode; reason: string; forced: boolean; added?: number; overflow?: number; notes?: string[] };
type AiPathResponse = AiPathResult & {
  mode?: PathMode; modeReason?: string;
  extension?: { baseCourseIds: string[]; layout: PathLayout; notes: string[]; addedCount: number; overflowCount: number };
};
// The saved path this one is linked to. snapshot is what was last saved; null means "take the
// current state as the saved one" (just opened from the account, before the layout was reconciled).
type SavedLink = { id: string; name: string; snapshot: string | null };
type StoredPath = AiPathResult & { manualLayout?: PathLayout | null; swaps?: SwapStep[]; saved?: SavedLink | null };

const draftStoragePrefix = "course-compass-ai-learning-path:user:";
// The retired generic questionnaire stored its answers here; they are removed on load.
const retiredQuestionnaireKey = "course-compass-ai-learning-path-questionnaire";
const semesterChoices = [1, 2, 3, 4, 5, 6, 7, 8];
const creditChoices = [3, 6, 9, 12, 15, 18];
const priorityLabels = ["", "核心", "重要", "延伸"];
// The pointer position decides first (so dropping on a semester or the overflow list works even
// when it is empty); keyboard drags have no pointer and fall back to the closest corners.
const collisionDetection: CollisionDetection = (args) => {
  const hits = args.pointerCoordinates ? pointerWithin(args) : [];
  return hits.length ? hits : closestCorners(args);
};
const discardMessage = "你已手動調整過課程順序。繼續會捨棄手動調整，改用 AI 排序重新排課。要繼續嗎？";

function QuestionDialog({ reply, answers, setAnswers, onSubmit }: {
  reply: StageOneReply; answers: SkillAnswers; setAnswers: (next: SkillAnswers) => void; onSubmit: (answers: SkillAnswers) => void;
}) {
  const choose = (id: string, index: number | undefined) => {
    const { [id]: removed, ...rest } = answers;
    void removed;
    setAnswers(index === undefined ? rest : { ...rest, [id]: index });
  };
  const answered = Object.keys(answers).length;
  return <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-xl" data-testid="ai-questions">
    <DialogHeader>
      <DialogTitle>幾個問題，幫你抓準起點</DialogTitle>
      <DialogDescription>修課紀錄還不足以判斷下面這些能力的程度。回答只會用來決定從哪一級的課開始，每題都可以略過。</DialogDescription>
    </DialogHeader>
    <div className="grid gap-4">
      {reply.questions.map((question, number) => <fieldset key={question.id} className="grid gap-1.5" data-question={question.id}>
        <legend className="text-sm font-bold">{number + 1}. {question.question}<span className="ml-2 text-xs font-normal text-[var(--subtle-text)]">{question.skill}</span></legend>
        {question.options.map((option, index) => <label key={option.label} className="flex items-start gap-2 rounded-lg border border-[var(--border)] p-2 text-sm has-[:checked]:border-[var(--nccu)] has-[:checked]:bg-[var(--surface-2)]">
          <input type="radio" className="mt-1" name={question.id} checked={answers[question.id] === index} onChange={() => choose(question.id, index)} />
          {option.label}
        </label>)}
        <label className="flex items-center gap-2 px-2 text-sm text-[var(--subtle-text)]">
          <input type="radio" name={question.id} checked={answers[question.id] === undefined} onChange={() => choose(question.id, undefined)} />
          略過這題
        </label>
      </fieldset>)}
    </div>
    <DialogFooter className="gap-2">
      <Button type="button" variant="outline" onClick={() => onSubmit({})}>全部略過，直接產生</Button>
      <Button type="button" onClick={() => onSubmit(answers)}>{answered ? "送出 " + answered + " 題並產生" : "產生路徑"}</Button>
    </DialogFooter>
  </DialogContent>;
}

function readStoredResult(key: string | null): StoredPath | null {
  if (!key) return null;
  try {
    const value = JSON.parse(localStorage.getItem(key) ?? "null") as StoredPath | null;
    return value && Array.isArray(value.courses) && Array.isArray(value.skills) && parsePlanTerm(value.startTerm) ? value : null;
  } catch {
    return null;
  }
}

export function AiLearningPath({ accountId, hasTranscript, openCourse, openSignIn, homeSchool, setHomeSchool }: {
  homeSchool: School;
  setHomeSchool: (school: School) => void;
  accountId?: string;
  openSignIn: () => void;
  hasTranscript: boolean;
  openCourse: (courseId: string) => void;
}) {
  const signedIn = Boolean(accountId);
  // The old shared draft has no reliable owner and must never be shown to another account.
  const storageKey = accountId ? draftStoragePrefix + encodeURIComponent(accountId) : null;
  const [goal, setGoal] = useState("");
  const [semesters, setSemesters] = useState(4);
  const [creditCap, setCreditCap] = useState(DEFAULT_CREDIT_CAP);
  // 納入外校課程: off = only the home school's courses are candidates; on = both schools, home school first.
  const [includeOther, setIncludeOther] = useState(false);
  const [result, setResult] = useState<AiPathResult | null>(null);
  const [manualLayout, setManualLayout] = useState<PathLayout | null>(null);
  // Swapped-in alternatives are manual edits too: they only exist together with a manual layout.
  const [swaps, setSwaps] = useState<SwapStep[]>([]);
  const [draft, setDraft] = useState<PathLayout | null>(null);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [loading, setLoading] = useState<"" | "analyzing" | "planning">("");
  // Step one is done and the AI has questions: the dialog shows them until the student answers or skips.
  const [pending, setPending] = useState<(StageOneReply & { ctx: RunContext }) | null>(null);
  const [modePrompt, setModePrompt] = useState<string | null>(null);
  const [decision, setDecision] = useState<Decision | null>(null);
  const [lastRun, setLastRun] = useState<RunContext | null>(null);
  const [answers, setAnswers] = useState<SkillAnswers>({});
  const [error, setError] = useState("");
  const [saved, setSaved] = useState<SavedLink | null>(null);
  const [saveName, setSaveName] = useState("");
  const [saving, setSaving] = useState(false);
  const [saveMessage, setSaveMessage] = useState("");
  const [paths, setPaths] = useState<SavedPathMeta[]>([]);

  // Puts a stored path (the draft, or one opened from the account) on screen.
  const applyStored = (stored: StoredPath, link: SavedLink | null) => {
    const start = parsePlanTerm(stored.startTerm);
    setResult(stored);
    setGoal(stored.goal);
    setSemesters(stored.semesters);
    setCreditCap(stored.creditCap);
    setIncludeOther(stored.includeOtherSchool === true);
    const swapped = Array.isArray(stored.swaps) && stored.manualLayout ? stored.swaps : [];
    const layout = start ? reconcileLayout(stored.manualLayout, applySwaps(stored.courses, swapped), planTerms(start, stored.semesters)) : null;
    setManualLayout(layout);
    setSwaps(layout ? swapped : []);
    setSaved(link);
    setDecision(null);
    setLastRun(null);
  };
  const fetchSaved = async (id: string) => {
    const response = await fetch("/api/learning-path/saved/" + encodeURIComponent(id));
    const data = await response.json().catch(() => null) as { path?: SavedPathMeta & { result: StoredPath }; error?: string } | null;
    if (!response.ok || !data?.path) throw new Error(data?.error ?? "無法開啟這條學習路徑。");
    const { result: stored, ...meta } = data.path;
    return { stored: { ...stored, semesters: meta.semesters, creditCap: meta.creditCap }, link: { id: meta.id, name: meta.name, snapshot: null } satisfies SavedLink };
  };
  const refreshPaths = async () => {
    try {
      const response = await fetch("/api/learning-path/saved");
      const data = await response.json().catch(() => null) as { paths?: SavedPathMeta[] } | null;
      if (response.ok && data?.paths) setPaths(data.paths);
    } catch { /* the list is a convenience */ }
  };

  useEffect(() => {
    queueMicrotask(async () => {
      try { localStorage.removeItem(retiredQuestionnaireKey); } catch { /* storage is optional */ }
      const draft = readStoredResult(storageKey);
      // "?path=<id>" (from 我的學習路徑) opens a saved path in this view.
      const pathId = new URLSearchParams(window.location.search).get("path");
      if (pathId) {
        if (signedIn) window.history.replaceState(null, "", window.location.pathname + "?view=map");
        const unsaved = draft && (!draft.saved || draft.saved.snapshot !== savedSnapshot({ ...draft, manualLayout: draft.manualLayout ?? null }));
        if (!signedIn) {
          setError("請先登入，才能開啟儲存的學習路徑。");
          openSignIn();
        } else if (!unsaved || window.confirm("目前的學習路徑有尚未儲存的內容，開啟儲存的路徑會取代它。要繼續嗎？")) {
          try {
            const opened = await fetchSaved(pathId);
            applyStored(opened.stored, opened.link);
            void refreshPaths();
            return;
          } catch (caught) {
            setError(caught instanceof Error ? caught.message : "無法開啟這條學習路徑。");
          }
        }
      }
      if (draft) applyStored(draft, signedIn ? draft.saved ?? null : null);
      if (signedIn) void refreshPaths();
    });
    // Runs once per mounted account (the page remounts this component when the account changes).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signedIn, storageKey]);

  const terms = useMemo(() => {
    const start = result && parsePlanTerm(result.startTerm);
    return start ? planTerms(start, semesters) : [];
  }, [result, semesters]);
  // Changing the semester count or credit cap only reruns the deterministic scheduler.
  const plan = useMemo(() => result ? scheduleLearningPath(result.courses, terms, creditCap) : null, [result, terms, creditCap]);
  const courses = useMemo(() => result ? applySwaps(result.courses, swaps) : [], [result, swaps]);
  const courseById = useMemo(() => new Map(courses.map((course) => [course.id, course])), [courses]);
  const titles = useMemo(() => new Map(courses.map((course) => [course.id, course.title])), [courses]);
  const aiLayout = useMemo(() => plan ? layoutFromPlan(plan) : null, [plan]);
  const layout = draft ?? manualLayout ?? aiLayout;
  const validation = useMemo(() => result && layout && !draft ? validateLayout(layout, courses, terms, creditCap) : null, [result, courses, layout, draft, terms, creditCap]);
  const explanations = useMemo(() => new Map(manualLayout ? [] : plan?.overflow.map((course) => [course.id, course.explanation]) ?? []), [plan, manualLayout]);

  useEffect(() => {
    if (!result || !storageKey) return;
    // The unsaved draft: survives a reload, is replaced by the next generated or opened path.
    try { localStorage.setItem(storageKey, JSON.stringify({ ...result, semesters, creditCap, manualLayout, swaps, saved })); } catch { /* storage is optional */ }
  }, [result, semesters, creditCap, manualLayout, swaps, saved, storageKey]);

  // What a save would write; compared with the last saved snapshot to show saved / unsaved changes.
  const snapshot = useMemo(
    () => result ? savedSnapshot({ goal: result.goal, semesters, creditCap, courses: result.courses, manualLayout, swaps }) : "",
    [result, semesters, creditCap, manualLayout, swaps],
  );
  useEffect(() => {
    if (saved && saved.snapshot === null && snapshot) queueMicrotask(() => setSaved((current) => current && current.snapshot === null ? { ...current, snapshot } : current));
  }, [saved, snapshot]);
  const saveState = !result ? "none" : !signedIn ? "guest" : !saved ? "unsaved" : saved.snapshot === null || saved.snapshot === snapshot ? "saved" : "dirty";

  // Opens one of the saved paths here (asks first when the current one has unsaved content).
  const openSaved = async (id: string) => {
    if ((saveState === "unsaved" || saveState === "dirty") && !window.confirm("目前的學習路徑有尚未儲存的內容，開啟儲存的路徑會取代它。要繼續嗎？")) return;
    setSaveMessage("");
    setError("");
    try {
      const opened = await fetchSaved(id);
      discardManual();
      applyStored(opened.stored, opened.link);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "無法開啟這條學習路徑。");
    }
  };

  // Saves the current path to the account: updates the linked one, or creates a new one.
  const savePath = async (asNew: boolean) => {
    if (!result) return;
    if (!signedIn) { openSignIn(); return; }
    setSaving(true);
    setSaveMessage("");
    const payload = { ...result, semesters, creditCap, manualLayout, swaps };
    try {
      const update = saved && !asNew;
      const response = await fetch(update ? "/api/learning-path/saved/" + encodeURIComponent(saved.id) : "/api/learning-path/saved", {
        method: update ? "PATCH" : "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify(update ? { result: payload } : { name: saveName.trim() || undefined, result: payload }),
      });
      const data = await response.json().catch(() => null) as { path?: SavedPathMeta; error?: string } | null;
      if (response.status === 404 && update) {
        setSaved(null);
        throw new Error("雲端找不到原本儲存的路徑（可能已刪除），請按「儲存」另存為新的路徑。");
      }
      if (!response.ok || !data?.path) throw new Error(data?.error ?? "儲存失敗，請稍後再試。");
      setSaved({ id: data.path.id, name: data.path.name, snapshot });
      setSaveName("");
      setSaveMessage(update ? "已更新" : "已儲存");
      void refreshPaths();
    } catch (caught) {
      setSaveMessage(caught instanceof Error ? caught.message : "儲存失敗，請稍後再試。");
    } finally {
      setSaving(false);
    }
  };


  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  // Changing the settings reruns the scheduler, which throws away manual edits, so ask first.
  const confirmDiscard = () => !manualLayout || window.confirm(discardMessage);
  const discardManual = () => {
    setManualLayout(null);
    setSwaps([]);
  };
  const clearPathState = () => {
    discardManual();
    setResult(null);
    setSaved(null);
    setSaveName("");
    setSaveMessage("");
    setDecision(null);
    setLastRun(null);
    setError("");
    try { if (storageKey) localStorage.removeItem(storageKey); } catch { /* storage is optional */ }
  };
  const clearPath = () => {
    if ((saveState === "unsaved" || saveState === "dirty") && !window.confirm("目前的學習路徑有尚未儲存的內容，確定要清空嗎？")) return;
    clearPathState();
  };
  const changeSemesters = (value: number) => {
    if (value === semesters || !confirmDiscard()) return;
    discardManual();
    setSemesters(value);
  };
  const changeCreditCap = (value: number) => {
    if (value === creditCap || !confirmDiscard()) return;
    discardManual();
    setCreditCap(value);
  };

  const post = async <T,>(url: string, payload: Record<string, unknown>) => {
    const response = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(payload) });
    const data = await response.json().catch(() => null) as (T & { error?: string }) | null;
    if (!response.ok || !data || data.error) throw new Error(data?.error ?? "目前無法產生學習路徑，請稍後再試。");
    return data;
  };
  const fail = (caught: unknown) => setError(caught instanceof Error ? caught.message : "目前無法產生學習路徑，請稍後再試。");

  // Step two: the signed step-one reply plus the answers (possibly none) become the path. When the AI
  // decided to extend, the response only carries the new courses and the whole new layout; the
  // courses that were already on the path are taken from the state it was generated from.
  const build = async (reply: StageOneReply & { ctx: RunContext }, given: SkillAnswers) => {
    const { ctx } = reply;
    setPending(null);
    setLoading("planning");
    setError("");
    try {
      const data = await post<AiPathResponse>("/api/learning-path/ai", {
        goal: ctx.prompt, semesters: ctx.semesters, creditCap: ctx.creditCap, school: ctx.homeSchool, includeOtherSchool: ctx.includeOther, skillsToken: reply.token, answers: given,
      });
      const { extension, mode, modeReason, ...path } = data;
      if (extension && ctx.base) {
        const existing = new Map(applySwaps(ctx.base.result.courses, ctx.base.swaps).map((course) => [course.id, course]));
        const kept = extension.baseCourseIds.map((id) => existing.get(id));
        if (kept.some((course) => !course)) throw new Error("目前的路徑在產生期間有變動，請重新產生。");
        setResult({ ...path, courses: [...kept as PathCourse[], ...path.courses], answers: [...(ctx.base.result.answers ?? []), ...(path.answers ?? [])] });
        setSemesters(path.semesters);
        setCreditCap(path.creditCap);
        setManualLayout(extension.layout);
        setSwaps([]);
        setSaved(ctx.base.saved);
        setDecision({ mode: "extend", reason: modeReason ?? "", forced: Boolean(ctx.forced), added: extension.addedCount, overflow: extension.overflowCount, notes: extension.notes });
      } else {
        discardManual();
        setResult(path);
        setDecision(ctx.base ? { mode: mode ?? "replace", reason: modeReason ?? "", forced: Boolean(ctx.forced) } : null);
      }
      setLastRun(ctx.base ? ctx : null);
    } catch (caught) {
      fail(caught);
    } finally {
      setLoading("");
    }
  };

  // Step one: skills and, only when the transcript cannot settle a level, a few questions about this goal.
  // With a path on screen it also sends that path, and the AI decides whether to extend it or replace it.
  const run = async (ctx: RunContext) => {
    setLoading("analyzing");
    setError("");
    try {
      const { base } = ctx;
      const current = base && base.result.courses.length ? {
        goal: base.result.goal, startTerm: base.result.startTerm, layout: base.layout,
        skills: base.result.skills.map(({ name, keywords, priority, level, levelBasis }) => ({ name, keywords, priority, level, levelBasis })),
      } : undefined;
      const reply = await post<StageOneReply>("/api/learning-path/ai/skills", {
        goal: ctx.prompt, school: ctx.homeSchool, includeOtherSchool: ctx.includeOther, ...(current ? { current } : {}), ...(current && ctx.forced ? { mode: ctx.forced } : {}),
      });
      const next = { ...reply, ctx: current ? ctx : { ...ctx, base: null } };
      if (!reply.questions.length) return await build(next, {});
      setAnswers({});
      setPending(next);
      setLoading("");
    } catch (caught) {
      fail(caught);
      setLoading("");
    }
  };
  const generate = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!signedIn) { openSignIn(); return; }
    if (loading || goal.trim().length < 2) return;
    if (result && layout) {
      setModePrompt(goal.trim());
      return;
    }
    return run({ prompt: goal.trim(), base: null, semesters, creditCap, homeSchool, includeOther });
  };
  const chooseGenerateMode = (mode: PathMode) => {
    if (!modePrompt || loading) return;
    const prompt = modePrompt;
    setModePrompt(null);
    if (mode === "replace") {
      clearPathState();
      void run({ prompt, base: null, semesters, creditCap, homeSchool, includeOther, forced: "replace" });
      return;
    }
    const base = result && layout ? { result, manualLayout, swaps, saved, layout } : null;
    void run({ prompt, base, semesters, creditCap, homeSchool, includeOther, forced: "extend" });
  };
  // The other mode, on the same starting path and request.
  const redo = (forced: PathMode) => {
    if (!loading && lastRun) return run({ ...lastRun, forced });
  };

  const dragStart = ({ active }: DragStartEvent) => setActiveId(String(active.id));
  const dragOver = ({ active, over }: DragOverEvent) => {
    if (!over || !layout) return;
    const base = layout;
    // Only cross-container moves happen live; reordering inside one list is applied when dropped.
    setDraft((current) => {
      const state = current ?? base;
      return findContainer(state, String(active.id)) === findContainer(state, String(over.id)) ? current : moveCourse(state, String(active.id), String(over.id));
    });
  };
  const dragEnd = ({ active, over }: DragEndEvent) => {
    const base = draft ?? layout;
    setActiveId(null);
    setDraft(null);
    if (!base || !aiLayout) return;
    const next = over ? moveCourse(base, String(active.id), String(over.id)) : base;
    setManualLayout(JSON.stringify(next) === JSON.stringify(aiLayout) && !swaps.length ? null : next);
  };
  const swapCourse = (slotId: string, alternativeId: string) => {
    if (!layout || swapAlternative(courses, slotId, alternativeId) === courses) return;
    setSwaps((current) => [...current, [slotId, alternativeId]]);
    setManualLayout(replaceInLayout(layout, slotId, alternativeId));
  };
  const dragCancel = () => {
    setActiveId(null);
    setDraft(null);
  };

  const containerName = (id: string) => id === OVERFLOW_ID ? "延伸選修" : terms.find(({ term }) => term === id)?.label ?? id;
  const find = (id: string) => layout && [...Object.entries(layout.terms), [OVERFLOW_ID, layout.overflow] as const].find(([, ids]) => ids.includes(id))?.[0];
  const announcements: Announcements = {
    onDragStart: ({ active }) => "已拿起" + (titles.get(String(active.id)) ?? "課程"),
    onDragOver: ({ active, over }) => over ? (titles.get(String(active.id)) ?? "課程") + "移到" + containerName(find(String(over.id)) ?? String(over.id)) : undefined,
    onDragEnd: ({ active, over }) => over ? (titles.get(String(active.id)) ?? "課程") + "已放到" + containerName(find(String(over.id)) ?? String(over.id)) : "已放下",
    onDragCancel: () => "已取消移動",
  };
  const activeCourse = activeId ? courseById.get(activeId) : undefined;
  const termWarnings = (id: string) => validation?.terms[id] ?? [];

  return <section className="course-roadmap" aria-labelledby="ai-path-title">
    <div className="roadmap-heading">
      <div>
        <h2 id="ai-path-title" className="flex items-center gap-2"><Sparkles size={18} /> AI 學習路徑</h2>
        <p>說說你想做到什麼，AI 會從{schoolNames[homeSchool]}課程{includeOther ? "（可納入" + schoolNames[otherSchool(homeSchool)] + "）" : ""}中挑課，再依先修、開課學期與學分上限排進接下來的學期。排好後可以自己拖曳調整順序。</p>
      </div>
    </div>
    <div className="mt-4 grid gap-3 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4 text-sm shadow-sm" data-save-card data-save-state={saveState} aria-label="儲存的學習路徑">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-extrabold">儲存的學習路徑{signedIn && paths.length > 0 && <span className="ml-2 font-normal text-[var(--subtle-text)]">{paths.length} 條</span>}</h3>
        {signedIn && <a className="font-bold underline" href={profileHref("paths")}>管理</a>}
      </div>
      {!signedIn ? <div className="flex flex-wrap items-center gap-3">
        <span>登入後可產生、儲存及載入你的 AI 學習路徑。</span>
      </div> : paths.length === 0 ? <p className="text-[var(--subtle-text)]">還沒有儲存的路徑。產生一條路徑後，可以存在這裡。</p>
        : <ul className="grid max-h-52 gap-1.5 overflow-y-auto" aria-label="已儲存的路徑清單" data-saved-paths>
          {paths.map((path) => <li key={path.id} className={"flex flex-wrap items-center gap-2 rounded-lg border px-3 py-2 " + (saved?.id === path.id ? "border-[var(--nccu)] bg-[var(--surface-2)]" : "border-[var(--border)]")}>
            <span className="min-w-0 flex-1"><span className="font-bold">{path.name}</span>
              <span className="ml-2 text-[var(--subtle-text)]">{path.courseCount} 門課・{path.semesters} 學期</span></span>
            {saved?.id === path.id ? <span className="font-bold" aria-current="true">目前載入</span>
              : <Button type="button" size="sm" variant="outline" onClick={() => void openSaved(path.id)}>載入</Button>}
          </li>)}
        </ul>}
      {signedIn && result && <div className="flex flex-wrap items-center gap-3 border-t border-[var(--border)] pt-3">
        <span className="font-bold" role="status">
          {saveState === "unsaved" ? "目前的路徑尚未儲存，只暫存在這台裝置。"
            : saveState === "saved" ? "已儲存「" + saved?.name + "」"
              : "「" + saved?.name + "」有尚未儲存的變更"}
        </span>
        {saveState === "unsaved" && <input value={saveName} maxLength={80} onChange={(event) => setSaveName(event.target.value)} aria-label="學習路徑名稱"
          placeholder="路徑名稱（選填，預設為目標與日期）" className="min-w-48 flex-1 rounded-lg border border-[var(--border)] bg-[var(--surface-2)] p-2" />}
        {saveState === "unsaved" && <Button type="button" size="sm" disabled={saving} onClick={() => savePath(false)}>{saving ? "儲存中…" : "儲存"}</Button>}
        {saveState === "dirty" && <Button type="button" size="sm" disabled={saving} onClick={() => savePath(false)}>{saving ? "更新中…" : "更新"}</Button>}
        {(saveState === "dirty" || saveState === "saved") && <Button type="button" size="sm" variant="outline" disabled={saving} onClick={() => savePath(true)}>另存新路徑</Button>}
        <Button type="button" size="sm" variant="outline" disabled={Boolean(loading) || saving} onClick={clearPath}><Trash2 size={14} /> 清空路徑</Button>
      </div>}
      {saveMessage && <p className="text-[var(--subtle-text)]" role="status">{saveMessage}</p>}
    </div>
    <form className="mt-4 grid gap-3" onSubmit={generate}>
      <label className="grid gap-1.5 text-sm font-bold">
        學習目標
        <textarea value={goal} onChange={(event) => setGoal(event.target.value)} maxLength={300} rows={2}
          placeholder="例如：我想做 app、想往資料分析發展、想學會做遊戲"
          className="w-full rounded-lg border border-[var(--border)] bg-[var(--surface-2)] p-2.5 text-base font-normal" />
      </label>
      <div className="roadmap-heading">
        <div className="roadmap-selectors">
          <label>幾學期內修完
            <select value={semesters} onChange={(event) => changeSemesters(Number(event.target.value))}>
              {semesterChoices.map((count) => <option key={count} value={count}>{count} 個學期</option>)}
            </select>
          </label>
          <label className="roadmap-school">本校
            <select value={homeSchool} onChange={(event) => setHomeSchool(event.target.value === "NTHU" ? "NTHU" : "NCCU")}>
              <option value="NCCU">政大</option>
              <option value="NTHU">清大</option>
            </select>
          </label>
          <label className="roadmap-other-school">
            <span className="flex items-center gap-2"><input type="checkbox" checked={includeOther} onChange={(event) => setIncludeOther(event.target.checked)} data-include-other />
              納入外校課程</span>
            <span className="text-xs font-normal text-[var(--subtle-text)]">{includeOther ? "也會挑" + schoolNames[otherSchool(homeSchool)] + "的課，本校優先" : "只從" + schoolNames[homeSchool] + "挑課"}</span>
          </label>
          <label>每學期給這條路徑的學分
            <select value={creditCap} onChange={(event) => changeCreditCap(Number(event.target.value))}>
              {creditChoices.map((credits) => <option key={credits} value={credits}>{credits} 學分</option>)}
            </select>
          </label>
        </div>
        <button type={signedIn ? "submit" : "button"} onClick={signedIn ? undefined : openSignIn}
          disabled={Boolean(loading) || (signedIn && goal.trim().length < 2)}
          className="flex items-center gap-2 rounded-xl bg-[var(--nccu)] px-4 py-2 text-sm font-bold text-white disabled:opacity-50">
          {loading ? <Loader2 size={15} className="animate-spin" /> : <Sparkles size={15} />}
          {!signedIn ? "登入後產生路徑" : loading === "analyzing" ? "分析目標中…" : loading ? "規劃中…" : result ? "產生" : "產生路徑"}
        </button>
      </div>
      {result && <p className="text-sm text-[var(--subtle-text)]" data-generate-hint>畫面上已有一條路徑：按「產生」時可選擇清空重排，或在現有路徑上延伸加課。</p>}
      {signedIn && !hasTranscript && <p className="text-sm">還沒有匯入成績，推薦不會排除已修過的課。<a className="font-bold underline" href={profileHref("transcripts")}>到個人檔案匯入成績</a></p>}
    </form>
    {error && <p className="mt-3 font-bold text-[#d65f43]" role="alert">{error}</p>}
    {loading && <p className="mt-3" role="status">{loading === "analyzing" ? "正在拆解目標、判斷你的程度…" : "正在檢索課程並排課，大約需要十幾秒。"}</p>}
    <Dialog open={Boolean(modePrompt)} onOpenChange={(open) => { if (!open) setModePrompt(null); }}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>畫面上已有一條學習路徑</DialogTitle>
          <DialogDescription>請問要清空目前的路徑重新規劃，還是在現有路徑上延伸加課？（已儲存到帳號的路徑不會被刪除。）</DialogDescription>
        </DialogHeader>
        <DialogFooter className="gap-2 sm:justify-end">
          <Button type="button" variant="outline" onClick={() => setModePrompt(null)}>取消</Button>
          <Button type="button" variant="outline" onClick={() => chooseGenerateMode("extend")}>在現有路徑延伸</Button>
          <Button type="button" onClick={() => chooseGenerateMode("replace")}>清空並產生新路徑</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
    <Dialog open={Boolean(pending)} onOpenChange={(open) => { if (!open) setPending(null); }}>
      {pending && <QuestionDialog reply={pending} answers={answers} setAnswers={setAnswers} onSubmit={(given) => build(pending, given)} />}
    </Dialog>
    {result && plan && layout && <>
      {decision && <div className="mt-4 flex flex-wrap items-center gap-3 rounded-xl border border-[var(--border)] bg-[var(--surface-2)] p-3 text-sm" data-mode-decision={decision.mode} role="status">
        <span className="min-w-0 flex-1">
          <span className="font-bold">{decision.forced ? "已改用：" : "AI 判斷："}{decision.mode === "extend" ? "延伸既有路徑" : "換新目標，整條重排"}</span>
          {decision.reason && !decision.forced && "（原因：" + decision.reason + "）"}
          {decision.mode === "extend" && <span>。新增 {decision.added} 門課{decision.overflow ? "，其中 " + decision.overflow + " 門排不下，放在延伸選修" : ""}；原有的課和你調整過的位置都沒有動。</span>}
          {decision.mode === "extend" && decision.notes?.map((note) => <span key={note} className="block text-[var(--subtle-text)]">{note}</span>)}
        </span>
        {lastRun && <Button type="button" size="sm" variant="outline" disabled={Boolean(loading)} onClick={() => redo(decision.mode === "extend" ? "replace" : "extend")}>
          {decision.mode === "extend" ? "改成換新目標重做" : "改成延伸既有路徑重做"}</Button>}
      </div>}
      <div className="mt-4 flex flex-wrap gap-2" aria-label="需要的能力">
        {result.skills.map((skill) => <div key={skill.name} className="grid gap-1" data-skill={skill.name}>
          <span className="rounded-full border border-[var(--border)] bg-[var(--surface-2)] px-3 py-1 text-sm font-bold">
            {skill.name} · {priorityLabels[skill.priority]}
            {skill.level && <span className="level-chip ml-2 rounded-full border px-2 py-0.5 text-xs font-bold" data-level={skill.level} title={skill.levelBasis}>目前：{skill.level}</span>}
          </span>
          {skill.level && skill.levelBasis && <span className="px-2 text-xs text-[var(--subtle-text)]">{skill.levelBasis}</span>}
        </div>)}
      </div>
      <p className="text-sm">目標「{result.goal}」・從 {result.candidateCount} 門候選課中挑出 {courses.length} 門
        {result.transcript.excludedCourses > 0 && "・已排除 " + result.transcript.excludedCourses + " 門修過的課"}。調整學期數或學分上限會直接重排，不會重新呼叫 AI。</p>
      {(result.skipped ?? result.satisfiedGroups ?? []).length > 0 && <p className="text-sm" data-skipped>
        因為你已經修過相同或相近的課而略過：{(result.skipped ?? result.satisfiedGroups ?? []).map(({ title, takenTitles }) => title + "（已修 " + takenTitles.join("、") + "）").join("；")}。</p>}
      {result.comment && <div className="mt-3 rounded-xl border border-[var(--border)] bg-[var(--surface-2)] p-3.5 text-sm" data-ai-comment>
        <p className="font-extrabold">AI 誠實評語</p>
        <p className="mt-1 leading-relaxed text-[var(--subtle-text)]">{result.comment}</p>
      </div>}
      <div className="mt-2 flex flex-wrap items-center gap-3 text-sm">
        <span className="text-[var(--subtle-text)]">用課程左邊的把手拖曳，可調整學期內順序、換學期，或移進移出延伸選修；鍵盤可按空白鍵拿起、方向鍵移動。</span>
        {manualLayout && <button type="button" onClick={discardManual}
          className="flex items-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--surface-2)] px-3 py-1.5 font-bold">
          <RotateCcw size={14} /> 重設為 AI 排序
        </button>}
        {manualLayout && <span className="font-bold">已手動調整</span>}
        {validation && validation.count > 0 && <span className="flex items-center gap-1 font-bold path-warning"><TriangleAlert size={14} /> {validation.count} 項提醒</span>}
      </div>
      <DndContext sensors={sensors} collisionDetection={collisionDetection} accessibility={{ announcements }}
        onDragStart={dragStart} onDragOver={dragOver} onDragEnd={dragEnd} onDragCancel={dragCancel}>
        <ol className="roadmap-stages">
          {terms.map((term) => <li key={term.term} className="roadmap-stage">
            <h3>{term.label}<span className="ml-2 text-sm font-normal text-[var(--subtle-text)]">{(layout.terms[term.term] ?? []).reduce((sum, id) => sum + (courseById.get(id)?.credits ?? 0), 0)} 學分</span></h3>
            {termWarnings(term.term).map((warning) => <WarningLine key={warning.message} warning={warning} />)}
            <DropList id={term.term} ids={layout.terms[term.term] ?? []} empty="這學期沒有排課，可以把課拖到這裡">
              {(layout.terms[term.term] ?? []).map((id) => <PathCourseCard key={id} course={courseById.get(id)} warnings={validation?.courses[id]}
                titles={titles} openCourse={openCourse} swap={swapCourse} home={homeSchool} />)}
            </DropList>
          </li>)}
        </ol>
        <div className="mt-4">
          <h3 className="font-extrabold">延伸選修・超出學期數</h3>
          <div className="mt-2">
            <DropList id={OVERFLOW_ID} ids={layout.overflow} empty="目前沒有延伸選修，可以把不想修的課拖到這裡">
              {layout.overflow.map((id) => <PathCourseCard key={id} course={courseById.get(id)} warnings={validation?.courses[id]} titles={titles} home={homeSchool}
                openCourse={openCourse} swap={swapCourse} explanation={explanations.get(id) ?? (manualLayout ? "已手動移到延伸選修" : undefined)} />)}
            </DropList>
          </div>
        </div>
        <DragOverlay>{activeCourse && <CardBody course={activeCourse} titles={titles} home={homeSchool} openCourse={openCourse}
          handle={<GripVertical size={16} className="mt-0.5 shrink-0 text-[var(--subtle-text)]" aria-hidden />} />}</DragOverlay>
      </DndContext>
      <details className="roadmap-notes" open={plan.notes.length > 0}>
        <summary>排課說明</summary>
        <ul>{!manualLayout && plan.notes.map((note) => <li key={note}>{note}</li>)}
          <li>開課學期是依近年政大開課紀錄推測，實際開課與選課資格請以校方課表為準。</li>
          {courses.some((course) => courseSchool(course) === "NTHU") && <li>清大課程只有單一學期的開課資料，無法推測通常開在哪個學期，排課時視為每學期都可以修，請自行確認。</li>}
          <li>手動調整後的提醒只供參考，不會阻止你的安排。</li></ul>
      </details>
    </>}
  </section>;
}

function WarningLine({ warning }: { warning: PathWarning }) {
  return <span className="path-warning flex items-start gap-1 text-sm font-bold" role="note"><TriangleAlert size={14} className="mt-0.5 shrink-0" aria-hidden />{warning.message}</span>;
}

function DropList({ id, ids, empty, children }: { id: string; ids: string[]; empty: string; children: ReactNode }) {
  const { setNodeRef, isOver } = useDroppable({ id });
  return <SortableContext id={id} items={ids} strategy={verticalListSortingStrategy}>
    <ul ref={setNodeRef} className="path-drop grid min-h-14 gap-2" data-over={isOver} data-container={id}>
      {children}
      {ids.length === 0 && <li className="rounded-lg border border-dashed border-[var(--border)] p-2 text-sm text-[var(--subtle-text)]">{empty}</li>}
    </ul>
  </SortableContext>;
}

type CardProps = {
  home: School;
  course?: PathCourse;
  swap?: (slotId: string, alternativeId: string) => void;
  titles: ReadonlyMap<string, string>;
  openCourse: (courseId: string) => void;
  explanation?: string;
  warnings?: PathWarning[];
};

// Red badge with the school's name on a course that is not from the home school.
function SchoolFlag({ course, home }: { course: { id: string; school?: string | null }; home: School }) {
  const label = schoolBadge(course, home);
  return label ? <span className="school-flag" data-school={courseSchool(course)} title={"這門課來自" + label}>{label}</span> : null;
}

function PathCourseCard(props: CardProps) {
  const { course, swap } = props;
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({ id: course?.id ?? "missing", disabled: !course });
  if (!course) return null;
  return <CardBody {...props} course={course} rootRef={setNodeRef} dragging={isDragging}
    extra={course.alternatives?.length && swap ? <AlternativesPanel course={course} alternatives={course.alternatives} openCourse={props.openCourse} swap={swap} home={props.home} /> : null}
    style={{ transform: CSS.Translate.toString(transform), transition, opacity: isDragging ? .4 : 1 }}
    handle={<button type="button" ref={setActivatorNodeRef} {...attributes} {...listeners} aria-label={"拖曳「" + course.title + "」調整順序"}
      className="mt-0.5 shrink-0 cursor-grab rounded p-0.5 text-[var(--subtle-text)] active:cursor-grabbing" style={{ touchAction: "none" }}>
      <GripVertical size={16} aria-hidden />
    </button>} />;
}

function CardBody({ home, course, titles, openCourse, explanation, warnings, rootRef, style, dragging, handle, extra }: CardProps & {
  course: PathCourse;
  rootRef?: (node: HTMLElement | null) => void;
  style?: CSSProperties;
  dragging?: boolean;
  handle: ReactNode;
  extra?: ReactNode;
}) {
  return <li ref={rootRef} className="roadmap-course" data-target={course.priority === 1} data-dragging={dragging} data-warning={Boolean(warnings?.length)}
    data-course-id={course.id} style={style}>
    <div className="flex items-start gap-1.5">
      {handle}
      <button type="button" onClick={() => openCourse(course.id)}>{course.title}</button>
      <SchoolFlag course={course} home={home} />
    </div>
    <span>{course.skill} · {course.credits} 學分 · {priorityLabels[course.priority]} · {termKindLabels[course.term]}</span>
    {course.reason && <span>{course.reason}</span>}
    {course.orderReason && <span className="italic">順序：{course.orderReason}</span>}
    {course.dependsOn.length > 0 && <span>先修：{course.dependsOn.map((id) => titles.get(id) ?? id).join("、")}</span>}
    {course.notes.map((note) => <span key={note}>{note}</span>)}
    {explanation && <span className="font-bold">{explanation}</span>}
    {warnings?.map((warning) => <WarningLine key={warning.message} warning={warning} />)}
    {extra}
  </li>;
}

function AlternativesPanel({ home, course, alternatives, openCourse, swap }: {
  home: School;
  course: PathCourse;
  alternatives: PathAlternative[];
  openCourse: (courseId: string) => void;
  swap: (slotId: string, alternativeId: string) => void;
}) {
  const [open, setOpen] = useState(false);
  return <div className="grid gap-1.5">
    <button type="button" aria-expanded={open} onClick={() => setOpen((value) => !value)}
      className="w-fit rounded-full border border-[var(--border)] bg-[var(--surface-2)] px-2.5 py-0.5 text-xs font-bold">
      可替換 {alternatives.length}
    </button>
    {open && <ul className="grid gap-1.5" aria-label={"「" + course.title + "」可替換的課程"}>
      {alternatives.map((alternative) => <li key={alternative.id} className="grid gap-0.5 rounded-lg border border-[var(--border)] bg-[var(--surface-2)] p-2" data-alternative-id={alternative.id}>
        <span className="flex flex-wrap items-center gap-1.5"><button type="button" className="w-fit text-left font-bold hover:underline" onClick={() => openCourse(alternative.id)}>{alternative.title}</button>
          <SchoolFlag course={alternative} home={home} /></span>
        <span>{alternative.credits} 學分 · {termKindLabels[alternative.term]}{alternative.department ? " · " + alternative.department : ""}</span>
        {alternative.note && <span>{alternative.note}</span>}
        <button type="button" onClick={() => swap(course.id, alternative.id)}
          className="mt-0.5 w-fit rounded-lg bg-[var(--nccu)] px-2.5 py-1 text-xs font-bold text-white">改選這門</button>
      </li>)}
    </ul>}
  </div>;
}
