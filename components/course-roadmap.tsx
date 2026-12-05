"use client";

import { useMemo, useState } from "react";
import { buildSemesterPlan, getCourseTranscriptStatuses } from "../lib/course-map";
import { type Curriculum, curricula, groupCurriculumRequirements, nccuDepartmentMapsUrl, nccuRequirementTableUrl } from "../lib/curricula";
import { classifyNccuCourse } from "../lib/nccu-study-profile";

type RoadmapCourse = {
  id: string;
  school: string;
  title: string;
  code: string;
  level?: string;
  prerequisites?: string;
};
type TranscriptRows = Parameters<typeof getCourseTranscriptStatuses>[1];

function departmentLabel({ department, track }: Curriculum) {
  return track ? `${department}（${track}）` : department;
}

const nccuCurricula = curricula.filter(({ school }) => school === "NCCU").sort((left, right) => right.year - left.year);
const departmentChoices = new Map<string, Curriculum[]>();
for (const curriculum of nccuCurricula) {
  const label = departmentLabel(curriculum);
  const options = departmentChoices.get(label) ?? [];
  options.push(curriculum);
  departmentChoices.set(label, options);
}
const colleges = new Map<string, string[]>();
for (const label of [...departmentChoices.keys()].sort((left, right) => left.localeCompare(right, "zh-TW"))) {
  const college = departmentChoices.get(label)?.find((curriculum) => curriculum.college)?.college
    ?? classifyNccuCourse({ unit: label, code: "" })?.college ?? "其他系所";
  const labels = colleges.get(college) ?? [];
  labels.push(label);
  colleges.set(college, labels);
}
const yearLabels = ["", "大一", "大二", "大三", "大四"];

function semesterLabel(semester: number) {
  return `${yearLabels[Math.ceil(semester / 2)]}${semester % 2 ? "上" : "下"}`;
}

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
  const [selection, setSelection] = useState<{ label: string; year: number | undefined } | null>(null);
  const matches = nccuCurricula.filter(({ department, year }) => department === homeDepartment && year === Number(admissionYear));
  const profileMatch = matches.length === 1 ? matches[0] : undefined;
  const label = selection?.label ?? (profileMatch ? departmentLabel(profileMatch) : "");
  const options = departmentChoices.get(label) ?? [];
  const selected = options.find(({ year }) => year === (selection?.year ?? profileMatch?.year)) ?? options[0];
  const officialYearUrl = nccuRequirementTableUrl(selected ? String(selected.year) : admissionYear);
  const groups = useMemo(() => selected ? groupCurriculumRequirements(selected, catalog) : [], [selected, catalog]);
  const statuses = useMemo(() => selected && completedRows ? getCourseTranscriptStatuses(catalog, completedRows) : undefined, [selected, catalog, completedRows]);
  return <section className="course-roadmap" aria-labelledby="department-roadmap-title">
    <div className="roadmap-heading">
      <div>
        <h2 id="department-roadmap-title">政大系所修課建議</h2>
        <p>依入學年度的系定必修表，查看各年級建議修習的課程。</p>
      </div>
      <div className="roadmap-selectors">
        <label>
          <span>系所或組別</span>
          <select value={label} onChange={(event) => setSelection({ label: event.target.value, year: selected?.year ?? profileMatch?.year })}>
            <option value="">選擇系所或組別</option>
            {[...colleges].map(([college, labels]) => <optgroup key={college} label={college}>
              {labels.map((name) => <option key={name} value={name}>{name}</option>)}
            </optgroup>)}
          </select>
        </label>
        <label>
          <span>入學年度</span>
          <select disabled={!selected} value={selected?.year ?? ""} onChange={(event) => setSelection({ label, year: Number(event.target.value) })}>
            {!selected && <option value="">選擇入學年度</option>}
            {options.map(({ year }) => <option key={year} value={year}>{year} 學年度</option>)}
          </select>
        </label>
      </div>
    </div>
    {selected && <ol className="roadmap-stages">
      {groups.map(({ semester, year, entries }) => <li key={semester ? `semester-${semester}` : `year-${year}`} className="roadmap-stage">
        <h3>{semester ? semesterLabel(semester) : year ? yearLabels[year] : "其他修課時段"}</h3>
        <ul>{[...entries].sort((first, second) =>
          Number(Boolean(first.course && statuses?.get(first.course.id) === "passed")) -
          Number(Boolean(second.course && statuses?.get(second.course.id) === "passed")),
        ).map(({ title, course, semesterCount, recommendedSemesters }) => {
          const status = course && statuses?.get(course.id);
          return <li key={title} className="roadmap-course" data-complete={status === "passed"}>
            {course ? <button type="button" onClick={() => openDetails(course)}>{title}</button> : <strong>{title}</strong>}
            {semesterCount && <span>共 {semesterCount} 學期</span>}
            {recommendedSemesters && <span>建議修習 · {recommendedSemesters.map(semesterLabel).join("、")}</span>}
          </li>;
        })}</ul>
      </li>)}
    </ol>}
    {selected && <details className="roadmap-notes">
      <summary>必修、群修與認列說明</summary>
      <ul>{selected.notes.map((note) => <li key={note}>{note}</li>)}</ul>
    </details>}
    <div className="roadmap-sources">
      {selected && selected.source !== officialYearUrl && <a href={selected.source} target="_blank" rel="noreferrer">查看本系官方資料</a>}
      <a href={nccuDepartmentMapsUrl} target="_blank" rel="noreferrer">政大各系課程地圖</a>
      <a href={officialYearUrl} target="_blank" rel="noreferrer">{selected ? `${selected.year} 學年度政大必修科目表` : "政大必修科目表"}</a>
    </div>
  </section>;
}
