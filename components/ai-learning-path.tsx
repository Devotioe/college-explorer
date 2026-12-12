"use client";

import { Loader2, Sparkles } from "lucide-react";
import { useEffect, useMemo, useState, type FormEvent } from "react";
import {
  DEFAULT_CREDIT_CAP, parsePlanTerm, planTerms, scheduleLearningPath, termKindLabels, type PathCourse, type PathSkill,
} from "../lib/ai-learning-path";

type AiPathResult = {
  goal: string;
  startTerm: string;
  semesters: number;
  creditCap: number;
  skills: PathSkill[];
  courses: PathCourse[];
  candidateCount: number;
  transcript: { signedIn: boolean; rows: number; excludedCourses: number };
};

const storageKey = "course-compass-ai-learning-path";
const semesterChoices = [1, 2, 3, 4, 5, 6, 7, 8];
const creditChoices = [3, 6, 9, 12, 15, 18];
const priorityLabels = ["", "核心", "重要", "延伸"];

function readStoredResult(): AiPathResult | null {
  try {
    const value = JSON.parse(localStorage.getItem(storageKey) ?? "null") as AiPathResult | null;
    return value && Array.isArray(value.courses) && Array.isArray(value.skills) && parsePlanTerm(value.startTerm) ? value : null;
  } catch {
    return null;
  }
}

export function AiLearningPath({ signedIn, hasTranscript, openTranscript, openCourse }: {
  signedIn: boolean;
  hasTranscript: boolean;
  openTranscript: () => void;
  openCourse: (courseId: string) => void;
}) {
  const [goal, setGoal] = useState("");
  const [semesters, setSemesters] = useState(4);
  const [creditCap, setCreditCap] = useState(DEFAULT_CREDIT_CAP);
  const [result, setResult] = useState<AiPathResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    queueMicrotask(() => {
      const stored = readStoredResult();
      if (!stored) return;
      setResult(stored);
      setGoal(stored.goal);
      setSemesters(stored.semesters);
      setCreditCap(stored.creditCap);
    });
  }, []);

  // Changing the semester count or credit cap only reruns the deterministic scheduler.
  const plan = useMemo(() => {
    const start = result && parsePlanTerm(result.startTerm);
    return result && start ? scheduleLearningPath(result.courses, planTerms(start, semesters), creditCap) : null;
  }, [result, semesters, creditCap]);
  const titles = useMemo(() => new Map(result?.courses.map((course) => [course.id, course.title]) ?? []), [result]);

  useEffect(() => {
    if (!result) return;
    try { localStorage.setItem(storageKey, JSON.stringify({ ...result, semesters, creditCap })); } catch { /* storage is optional */ }
  }, [result, semesters, creditCap]);

  const generate = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (loading || goal.trim().length < 2) return;
    setLoading(true);
    setError("");
    try {
      const response = await fetch("/api/learning-path/ai", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ goal: goal.trim(), semesters, creditCap, school: "NCCU" }),
      });
      const data = await response.json().catch(() => null) as (AiPathResult & { error?: string }) | null;
      if (!response.ok || !data || data.error) throw new Error(data?.error ?? "目前無法產生學習路徑，請稍後再試。");
      setResult(data);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "目前無法產生學習路徑，請稍後再試。");
    } finally {
      setLoading(false);
    }
  };

  return <section className="course-roadmap" aria-labelledby="ai-path-title">
    <div className="roadmap-heading">
      <div>
        <h2 id="ai-path-title" className="flex items-center gap-2"><Sparkles size={18} /> AI 學習路徑</h2>
        <p>說說你想做到什麼，AI 會從政大課程中挑課，再依先修、開課學期與學分上限排進接下來的學期。</p>
      </div>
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
            <select value={semesters} onChange={(event) => setSemesters(Number(event.target.value))}>
              {semesterChoices.map((count) => <option key={count} value={count}>{count} 個學期</option>)}
            </select>
          </label>
          <label>每學期給這條路徑的學分
            <select value={creditCap} onChange={(event) => setCreditCap(Number(event.target.value))}>
              {creditChoices.map((credits) => <option key={credits} value={credits}>{credits} 學分</option>)}
            </select>
          </label>
        </div>
        <button type="submit" disabled={loading || goal.trim().length < 2}
          className="flex items-center gap-2 rounded-xl bg-[var(--nccu)] px-4 py-2 text-sm font-bold text-white disabled:opacity-50">
          {loading ? <Loader2 size={15} className="animate-spin" /> : <Sparkles size={15} />}
          {loading ? "規劃中…" : result ? "重新產生" : "產生路徑"}
        </button>
      </div>
      {!signedIn ? <p className="text-sm">未登入時不會排除已修過的課。<button type="button" className="font-bold underline" onClick={openTranscript}>登入並匯入成績</button>可以讓推薦更準。</p>
        : !hasTranscript && <p className="text-sm">還沒有匯入成績，推薦不會排除已修過的課。<button type="button" className="font-bold underline" onClick={openTranscript}>匯入成績</button></p>}
    </form>
    {error && <p className="mt-3 font-bold text-[#d65f43]" role="alert">{error}</p>}
    {loading && <p className="mt-3" role="status">正在拆解目標、檢索課程並排課，大約需要十幾秒。</p>}
    {result && plan && <>
      <div className="mt-4 flex flex-wrap gap-2" aria-label="需要的能力">
        {result.skills.map((skill) => <span key={skill.name} className="rounded-full border border-[var(--border)] bg-[var(--surface-2)] px-3 py-1 text-sm font-bold">
          {skill.name} · {priorityLabels[skill.priority]}
        </span>)}
      </div>
      <p className="text-sm">目標「{result.goal}」・從 {result.candidateCount} 門候選課中挑出 {result.courses.length} 門
        {result.transcript.excludedCourses > 0 && "・已排除 " + result.transcript.excludedCourses + " 門修過的課"}。調整學期數或學分上限會直接重排，不會重新呼叫 AI。</p>
      <ol className="roadmap-stages">
        {plan.terms.map((term) => <li key={term.term} className="roadmap-stage">
          <h3>{term.label}<span className="ml-2 text-sm font-normal text-[var(--subtle-text)]">{term.credits} 學分</span></h3>
          {term.courses.length ? <ul>{term.courses.map((course) => <PathCourseCard key={course.id} course={course} titles={titles} openCourse={openCourse} />)}</ul>
            : <span className="text-sm text-[var(--subtle-text)]">這學期沒有排課</span>}
        </li>)}
      </ol>
      {plan.overflow.length > 0 && <div className="mt-4">
        <h3 className="font-extrabold">延伸選修・超出學期數</h3>
        <ul className="mt-2 grid gap-2 sm:grid-cols-2">{plan.overflow.map((course) => <PathCourseCard key={course.id} course={course} titles={titles}
          openCourse={openCourse} explanation={course.explanation} />)}</ul>
      </div>}
      <details className="roadmap-notes" open={plan.notes.length > 0}>
        <summary>排課說明</summary>
        <ul>{plan.notes.map((note) => <li key={note}>{note}</li>)}
          <li>開課學期是依近年政大開課紀錄推測，實際開課與選課資格請以校方課表為準。</li></ul>
      </details>
    </>}
  </section>;
}

function PathCourseCard({ course, titles, openCourse, explanation }: {
  course: PathCourse;
  titles: ReadonlyMap<string, string>;
  openCourse: (courseId: string) => void;
  explanation?: string;
}) {
  return <li className="roadmap-course" data-target={course.priority === 1}>
    <button type="button" onClick={() => openCourse(course.id)}>{course.title}</button>
    <span>{course.skill} · {course.credits} 學分 · {priorityLabels[course.priority]} · {termKindLabels[course.term]}</span>
    {course.reason && <span>{course.reason}</span>}
    {course.dependsOn.length > 0 && <span>先修：{course.dependsOn.map((id) => titles.get(id) ?? id).join("、")}</span>}
    {course.notes.map((note) => <span key={note}>{note}</span>)}
    {explanation && <span className="font-bold">{explanation}</span>}
  </li>;
}
