"use client";

import { AlertTriangle, CalendarDays, Trash2 } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { describeMeetings, formatPlanTime, nccuGridPeriods, normalizePlanTerm, parsePlanMeetings, placePlanMeetings, planSectionFromOffering, weekdayLabels, type PlanEntry, type PlanSection } from "../lib/course-plan";
import type { NccuOffering } from "../lib/nccu-offerings";
import { Dialog, DialogContent, DialogTitle } from "./ui/dialog";

type PlanCourse = { id: string; title: string; school: PlanEntry["school"]; code: string; time: string; teacher: string; semester?: string; latestOfferingTerm?: string };

const schools = { NCCU: "政大", NTHU: "清大" };
const termLabel = (term: string) => `${term.split("-")[0]} 學年度第 ${term.split("-")[1]} 學期`;
const byTerm = (left: string, right: string) => right.localeCompare(left, "zh-TW", { numeric: true });

export function CoursePlanPicker({ course, preferredTerm, entries, close, save }: {
  course: PlanCourse; preferredTerm?: string; entries: readonly PlanEntry[]; close: () => void; save: (entry: PlanEntry) => void;
}) {
  const [offerings, setOfferings] = useState<NccuOffering[]>();
  const [error, setError] = useState(false);
  const [term, setTerm] = useState("");
  const [code, setCode] = useState("");
  useEffect(() => {
    if (course.school !== "NCCU") return;
    const controller = new AbortController();
    void fetch(`/api/courses/${encodeURIComponent(course.id)}`, { signal: controller.signal }).then(async (response) => {
      if (!response.ok) throw new Error();
      const data = await response.json() as { course: { offerings?: NccuOffering[] } };
      setOfferings(data.course.offerings ?? []);
    }).catch(() => { if (!controller.signal.aborted) setError(true); });
    return () => controller.abort();
  }, [course.id, course.school]);

  const sections: PlanSection[] = offerings?.length
    ? offerings.map(planSectionFromOffering).filter((section) => section !== undefined)
    : [{ term: normalizePlanTerm(course.latestOfferingTerm || course.semester || ""), code: course.code, teacher: course.teacher, slots: course.time }].filter((row) => row.term);
  const terms = [...new Set(sections.map((row) => row.term))].sort(byTerm);
  const existing = entries.filter(({ courseId }) => courseId === course.id);
  const currentTerm = [term, preferredTerm, existing[0]?.term].find((candidate) => candidate && terms.includes(candidate)) ?? terms[0];
  const choices = sections.filter((row) => row.term === currentTerm);
  const previous = existing.find((row) => row.term === currentTerm);
  const selected = choices.find((row) => row.code === (code || previous?.code)) ?? choices[0];
  const loading = course.school === "NCCU" && !offerings && !error;
  const entry = selected && { ...selected, courseId: course.id, title: course.title, school: course.school };

  return <Dialog open onOpenChange={(open) => { if (!open) close(); }}>
    <DialogContent className="plan-picker" aria-describedby={undefined}>
      <DialogTitle>規劃課表</DialogTitle>
      <p className="plan-picker-course">{course.title} <span>{schools[course.school]}</span></p>
      {loading ? <p role="status">正在讀取開課班次…</p> : error ? <p role="alert">讀取班次失敗，請關閉後再試一次。</p> : !entry ? <p>目前沒有可規劃的開課班次。</p> : <>
        <label>開課學期<select value={currentTerm} onChange={(event) => { setTerm(event.target.value); setCode(""); }}>
          {terms.map((value) => <option key={value} value={value}>{termLabel(value)}</option>)}
        </select></label>
        <label>開課班次<select value={selected.code} onChange={(event) => setCode(event.target.value)}>
          {choices.map((row) => <option key={row.code} value={row.code}>{row.code}{row.teacher ? `・${row.teacher}` : ""}・{describeMeetings(parsePlanMeetings(course.school, row.slots)) || "時間待確認"}</option>)}
        </select></label>
        <button type="button" className="primary-action justify-self-start" onClick={() => save(entry)}><CalendarDays size={16} />{previous ? "更新課表" : "加入課表"}</button>
      </>}
    </DialogContent>
  </Dialog>;
}

export function CoursePlan({ entries, term, setTerm, explore, canEdit, edit, remove, storageError }: {
  entries: readonly PlanEntry[]; term?: string; setTerm: (term: string) => void; explore: () => void;
  canEdit: (id: string) => boolean; edit: (id: string) => void; remove: (entry: PlanEntry) => void; storageError: boolean;
}) {
  const terms = [...new Set(entries.map((entry) => entry.term))].sort(byTerm);
  const currentTerm = term && terms.includes(term) ? term : terms[0];
  const currentEntries = entries.filter((entry) => entry.term === currentTerm);
  const meetings = useMemo(() => placePlanMeetings(entries, currentTerm), [entries, currentTerm]);
  const conflicts = new Set(meetings.filter(({ conflict }) => conflict).map(({ entry }) => entry.courseId));
  const hasNccu = currentEntries.some(({ school }) => school === "NCCU");
  const days = Math.max(5, ...meetings.map(({ day }) => day + 1));
  const start = Math.floor(Math.min(480, ...meetings.map((meeting) => meeting.start)) / 60) * 60;
  const end = Math.ceil(Math.max(1320, ...meetings.map((meeting) => meeting.end)) / 60) * 60;
  const rows = (end - start) / 60;
  const hours = Array.from({ length: rows }, (_, index) => start + index * 60);
  const periods = new Map(nccuGridPeriods.map(([period, minute]) => [Math.floor(minute / 60) * 60, period]));

  return <section className="weekly-plan" aria-labelledby="weekly-plan-heading">
    <header className="weekly-plan-header">
      <div><h1 id="weekly-plan-heading">我的課表</h1>{!currentTerm && <p>用課程卡片旁的行事曆圖示加入課程。</p>}</div>
      {currentTerm && <select aria-label="課表學期" value={currentTerm} onChange={(event) => setTerm(event.target.value)}>
        {terms.map((value) => <option value={value} key={value}>{value}</option>)}
      </select>}
    </header>
    {storageError && <p className="plan-alert" role="alert">此瀏覽器目前無法儲存課表。</p>}
    {conflicts.size > 0 && <p className="plan-alert" role="status"><AlertTriangle size={17} aria-hidden="true" />有 {conflicts.size} 門課程時間重疊，課表以紅框並排顯示。</p>}
    {!currentTerm ? <button type="button" className="primary-action" onClick={explore}>探索課程</button> : <>
      <div className="plan-grid-scroll" role="region" aria-label="每週課表" tabIndex={0}>
        <div className="plan-grid" style={{ gridTemplateColumns: `4.6rem repeat(${days}, minmax(0, 1fr))` }}>
          <div className="plan-grid-heading">{hasNccu ? "政大節次" : "時間"}</div>
          {weekdayLabels.slice(0, days).map((day) => <div key={day} className="plan-grid-heading">{day}</div>)}
          <div className="plan-grid-times" aria-hidden="true">
            {hours.map((hour) => <div key={hour}><span>{formatPlanTime(hour)}</span>{hasNccu && <small>{periods.get(hour)}</small>}</div>)}
          </div>
          {weekdayLabels.slice(0, days).map((day, index) => <div key={day} className="plan-grid-day" style={{ height: `${rows * 68}px` }}>
            {meetings.filter((meeting) => meeting.day === index).map(({ entry, start: from, end: to, conflict, lane, laneCount }) =>
              <article key={`${entry.courseId}-${from}-${to}`} className="plan-meeting" data-school={entry.school} data-conflict={conflict}
                aria-label={`${entry.title}，${day} ${formatPlanTime(from)} 到 ${formatPlanTime(to)}${conflict ? "，衝堂" : ""}`}
                style={{ top: (from - start) / 60 * 68, height: (to - from) / 60 * 68, left: `${lane / laneCount * 100}%`, width: `${100 / laneCount}%` }}>
                <span>{formatPlanTime(from)}–{formatPlanTime(to)}</span><strong>{entry.title}</strong>
              </article>)}
          </div>)}
        </div>
      </div>
      <ul className="plan-course-list">
        {currentEntries.map((entry) => <li key={entry.courseId}>
          <div><strong>{entry.title}</strong><p>{schools[entry.school]}・{entry.code}・{describeMeetings(parsePlanMeetings(entry.school, entry.slots)) || "上課時間待確認"}{conflicts.has(entry.courseId) && <span className="plan-conflict-label">・衝堂</span>}</p></div>
          <div className="plan-course-actions">{canEdit(entry.courseId) && <button type="button" className="course-compare-action" onClick={() => edit(entry.courseId)} aria-label={`更換 ${entry.title} 班次`}>更換班次</button>}
            <button type="button" className="course-compare-icon" onClick={() => remove(entry)} aria-label={`移除 ${entry.title}`}><Trash2 size={15} /></button></div>
        </li>)}
      </ul>
    </>}
  </section>;
}
