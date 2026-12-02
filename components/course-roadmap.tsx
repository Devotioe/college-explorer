"use client";

import { useMemo, useState } from "react";
import { buildSemesterPlan, getCourseTranscriptStatuses } from "../lib/course-map";
import { curricula, curriculumId, groupCurriculumRequirements, nccuDepartmentMapsUrl, nccuRequirementTableUrl } from "../lib/curricula";

type RoadmapCourse = {
  id: string;
  school: string;
  title: string;
  code: string;
  level?: string;
  prerequisites?: string;
};
type TranscriptRows = Parameters<typeof getCourseTranscriptStatuses>[1];

const nccuCurricula = curricula.filter(({ school }) => school === "NCCU").sort((left, right) =>
  left.department.localeCompare(right.department, "zh-TW") || right.year - left.year,
);
const yearLabels = ["", "大一", "大二", "大三", "大四"];

export function CourseSemesterPlan<T extends RoadmapCourse>({ target, catalog, completedRows, openDetails, show }: {
  target: T;
  catalog: readonly T[];
  completedRows?: TranscriptRows;
  openDetails: (course: T) => void;
  show: boolean;
}) {
  const plan = useMemo(() => buildSemesterPlan([target], catalog, completedRows ?? []), [target, catalog, completedRows]);
  const completed = plan.complete.has(target.id);
  if (!show && !completed) return null;
  const plannedCourses = new Map(plan.semesters.flatMap(([, entries]) => entries.map(({ course }) => [course.id, course] as const)));
  return <section className="course-roadmap" aria-labelledby="target-roadmap-title">
    <h2 id="target-roadmap-title">目標課修課順序</h2>
    <p>{completed ? "成績單已有這門目標課的及格紀錄。"
      : "依可配對的官方先修推算，從下一個可修學期起算。實際開課日期與選課資格請查校方課表。"}</p>
    {plan.semesters.length > 0 && <ol className="roadmap-stages">
      {plan.semesters.map(([semester, entries]) => <li key={semester} className="roadmap-stage">
        <h3>第 {semester} 個學期</h3>
        <ul>{entries.map(({ course, target: isTarget }) => {
          const incoming = plan.edges.filter(({ to }) => to === course.id);
          return <li key={course.id} className="roadmap-course" data-target={isTarget}>
            <button type="button" onClick={() => openDetails(course)}>{course.title}</button>
            <span>{isTarget ? "目標課程" : "官方先修"} · {course.code}</span>
            {incoming.map(({ from, alternative }) => <span key={from}>
              {alternative ? "規劃採用的擇一先修" : "接續"} · {plannedCourses.get(from)?.title}
            </span>)}
          </li>;
        })}</ul>
      </li>)}
    </ol>}
    {!completed && !plannedCourses.has(target.id) && <p className="roadmap-pending">目標課的修課時間待確認。</p>}
    {plan.notes.length > 0 && <details className="roadmap-notes" open={!completed && !plannedCourses.has(target.id)}>
      <summary>須核對的先修與限制</summary>
      <ul>{plan.notes.map((note) => <li key={note}>{note}</li>)}</ul>
    </details>}
  </section>;
}

export function DepartmentCoursePlan<T extends RoadmapCourse>({ catalog, completedRows, homeDepartment, admissionYear, openDetails }: {
  catalog: readonly T[];
  completedRows?: TranscriptRows;
  homeDepartment?: string;
  admissionYear?: string | null;
  openDetails: (course: T) => void;
}) {
  const [selection, setSelection] = useState<string | null>(null);
  const match = nccuCurricula.find(({ department, year }) =>
    department === homeDepartment && year === Number(admissionYear));
  const selectedId = selection ?? (match ? curriculumId(match) : "");
  const selected = nccuCurricula.find((curriculum) => curriculumId(curriculum) === selectedId);
  const groups = useMemo(() => selected ? groupCurriculumRequirements(selected, catalog) : [], [selected, catalog]);
  const statuses = useMemo(() => selected && completedRows ? getCourseTranscriptStatuses(catalog, completedRows) : undefined, [selected, catalog, completedRows]);
  return <section className="course-roadmap" aria-labelledby="department-roadmap-title">
    <div className="roadmap-heading">
      <div>
        <h2 id="department-roadmap-title">政大系所修課建議</h2>
        <p>依入學年度的系定必修表，查看各年級建議修習的課程。</p>
      </div>
      <label>
        <span>系所與入學年度</span>
        <select value={selectedId} onChange={(event) => setSelection(event.target.value)}>
          <option value="">選擇系所與入學年度</option>
          {nccuCurricula.map((curriculum) => <option key={curriculumId(curriculum)} value={curriculumId(curriculum)}>
            {curriculum.department} · {curriculum.year} 學年度
          </option>)}
        </select>
      </label>
    </div>
    {selected && <ol className="roadmap-stages">
      {groups.map(({ semester, year, entries }) => <li key={semester ? `semester-${semester}` : `year-${year}`} className="roadmap-stage">
        <h3>{year ? `${yearLabels[year]}${semester ? semester % 2 ? "上" : "下" : ""}` : "學期未指定"}</h3>
        <ul>{[...entries].sort((first, second) =>
          Number(Boolean(first.course && statuses?.get(first.course.id) === "passed")) -
          Number(Boolean(second.course && statuses?.get(second.course.id) === "passed")),
        ).map(({ title, course }) => {
          const status = course && statuses?.get(course.id);
          return <li key={title} className="roadmap-course" data-complete={status === "passed"}>
            {course ? <button type="button" onClick={() => openDetails(course)}>{title}</button> : <strong>{title}</strong>}
          </li>;
        })}</ul>
      </li>)}
    </ol>}
    {selected && <details className="roadmap-notes">
      <summary>必修、群修與認列說明</summary>
      <ul>{selected.notes.map((note) => <li key={note}>{note}</li>)}</ul>
    </details>}
    <div className="roadmap-sources">
      {selected && <a href={selected.source} target="_blank" rel="noreferrer">查看本系官方資料</a>}
      <a href={nccuDepartmentMapsUrl} target="_blank" rel="noreferrer">政大各系課程地圖</a>
      <a href={nccuRequirementTableUrl(selected ? String(selected.year) : admissionYear)} target="_blank" rel="noreferrer">政大必修科目表</a>
    </div>
  </section>;
}
