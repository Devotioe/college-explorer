"use client";

import { GitCompareArrows, Plus, RefreshCw, X } from "lucide-react";
import { useMemo, useRef, useState } from "react";
import { getSharedCourseOffering, rankComparisonCourses } from "../lib/course-comparison";
import { getDirectCoursePrerequisite } from "../lib/course-map";
import { Command, CommandEmpty, CommandInput, CommandItem, CommandList } from "./ui/command";
import { Dialog, DialogClose, DialogContent, DialogTitle, DialogTrigger } from "./ui/dialog";

type CourseOption = {
  id: string; school: "NCCU" | "NTHU"; title: string; titleEn: string; code: string; unit: string;
  credits: number; time: string; language: string; tags: string[]; summary: string; offeringCodes?: string[];
  level?: string; prerequisites?: string; latestOfferingTerm?: string;
};

export type ComparisonSlots<T> = [T | null, T | null];
type Slot = 0 | 1;

function searchKey(value: string) {
  return value.normalize("NFKC").trim().toLowerCase();
}

export function CourseComparison<T extends CourseOption>({ target, catalog, courses, onChange, schoolLabels }: {
  target: T; catalog: readonly T[]; courses: ComparisonSlots<T>; onChange: (slot: Slot, course: T | null) => void;
  schoolLabels: Record<CourseOption["school"], string>;
}) {
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<Slot | null>(null);
  const [query, setQuery] = useState("");
  const controls = useRef<(HTMLButtonElement | null)[]>([]);
  const similar = useMemo(() => open ? rankComparisonCourses(target, catalog) : [], [open, target, catalog]);
  const options = useMemo(() => {
    if (editing === null) return [];
    const blocked = new Set([target.id, courses[1 - editing]?.id]);
    const terms = searchKey(query).split(/\s+/u).filter(Boolean);
    const choices = new Map<string, T>();
    for (const course of similar) {
      if (blocked.has(course.id) || choices.has(course.id)) continue;
      const codes = [course.code, ...(course.offeringCodes ?? [])];
      const searchText = searchKey([course.title, course.titleEn, course.code, course.unit, course.level,
        schoolLabels[course.school], ...codes, ...codes.map((code) => code.replace(/[\s\p{Pd}]/gu, ""))].join(" "));
      if (terms.every((term) => searchText.includes(term))) choices.set(course.id, course);
      if (choices.size === 12) break;
    }
    return [...choices.values()];
  }, [courses, editing, query, similar, schoolLabels, target.id]);

  function toggle(next: boolean) {
    setOpen(next);
    if (!next) setEditing(null);
  }

  function choose(slot: Slot, course: T | null) {
    onChange(slot, course);
    setEditing(null);
    requestAnimationFrame(() => controls.current[slot]?.focus());
  }

  function edit(slot: Slot) {
    setQuery("");
    setEditing(slot);
  }

  return <Dialog open={open} onOpenChange={toggle}>
    <DialogTrigger asChild>
      <button type="button" className="learning-compare-trigger"><GitCompareArrows size={14} aria-hidden="true" />比較課程</button>
    </DialogTrigger>
    <DialogContent aria-describedby={undefined} showCloseButton={false} className="course-compare-panel">
      <header className="course-compare-header">
        <DialogTitle>課程比較</DialogTitle>
        <DialogClose asChild>
          <button type="button" className="course-compare-icon" aria-label="關閉課程比較"><X size={17} /></button>
        </DialogClose>
      </header>
      <div className="course-compare-grid">
        <div className="course-compare-card" data-target="true">
          <CourseFacts course={target} school={schoolLabels[target.school]} target />
        </div>
        {([0, 1] as const).map((slot) => {
          const course = courses[slot];
          return course ? <div key={slot} className="course-compare-card" data-editing={editing === slot}>
            <CourseFacts course={course} school={schoolLabels[course.school]} />
            <div className="course-compare-actions">
              <button type="button" className="course-compare-action" ref={(node) => { controls.current[slot] = node; }}
                aria-label={`更換 ${course.title}`} onClick={() => edit(slot)}><RefreshCw size={14} />更換</button>
              <button type="button" className="course-compare-icon" aria-label={`移除 ${course.title}`} onClick={() => choose(slot, null)}><X size={15} /></button>
            </div>
          </div> : <button type="button" key={slot} className="course-compare-card course-compare-empty" data-editing={editing === slot}
            ref={(node) => { controls.current[slot] = node; }} aria-label={`加入比較課程 ${slot + 1}`} onClick={() => edit(slot)}>
            <Plus size={20} aria-hidden="true" />加入比較課程
          </button>;
        })}
      </div>
      <ComparisonGuidance selected={[target, ...courses.filter((course) => course !== null)]} catalog={catalog} />
      {editing !== null && <Command shouldFilter={false} className="course-compare-search h-auto">
        <CommandInput aria-label="搜尋相似課程" placeholder="在相似課程中搜尋課名、課號或系所" value={query} onValueChange={setQuery} autoFocus />
        <CommandList className="max-h-40" aria-label="可比較課程">
          <CommandEmpty>{query.trim() ? "沒有符合搜尋條件的相似課程" : "目前沒有足夠相似的課程"}</CommandEmpty>
          {options.map((course) => <CommandItem key={course.id} value={course.id} onSelect={() => choose(editing, course)} className="course-compare-option">
            <strong>{course.title}</strong><span>{[schoolLabels[course.school], course.code, course.level, course.unit].filter(Boolean).join(" · ")}</span>
          </CommandItem>)}
        </CommandList>
      </Command>}
    </DialogContent>
  </Dialog>;
}

function ComparisonGuidance<T extends CourseOption>({ selected, catalog }: { selected: T[]; catalog: readonly T[] }) {
  const pairs = selected.flatMap((left, index) => selected.slice(index + 1).map((right) => [left, right] as const));
  return pairs.map(([left, right]) => {
    const key = `${left.id}-${right.id}`;
    const links = [[left, right], [right, left]].flatMap(([previous, next]) => {
      const prerequisite = getDirectCoursePrerequisite(next, previous, catalog);
      return prerequisite ? [{ previous, next, prerequisite }] : [];
    });
    if (links.length) return <div key={key} className="course-compare-guidance">
      <strong>官方修課順序</strong>
      {links.map(({ previous, next, prerequisite }) => <p key={previous.id}>
        {previous.title}（{previous.code}）→ {next.title}（{next.code}）
        {prerequisite.alternative ? " · 擇一先修" : " · 先修"} · {prerequisite.conditions.join("、")}
        {prerequisite.audience && prerequisite.audience !== "全校" ? ` · 適用於${prerequisite.audience}` : ""}
      </p>)}
    </div>;

    const shared = getSharedCourseOffering(left, right);
    if (shared) return <div key={key} className="course-compare-guidance">
      <strong>同時段授課 · 無先修順序</strong>
      <p>{shared.term} {shared.schedule}，共用 Moodle。評量相同，{shared.assessment}。可依選課資格擇一。</p>
      <div className="course-compare-source-links">
        {[left, right].map(({ id, code }) => <a key={id} href={shared.sources[code]} target="_blank" rel="noreferrer">{code} 大綱</a>)}
      </div>
    </div>;

    return left.level && right.level && left.level !== right.level ? <div key={key} className="course-compare-guidance">
      <strong>難度與順序待確認</strong>
      <p>{left.code} 與 {right.code} 的難度差異和先後順序，需依課綱內容及先修條件確認。</p>
    </div> : null;
  });
}

function CourseFacts({ course, school, target = false }: { course: CourseOption; school: string; target?: boolean }) {
  const prerequisites = course.prerequisites?.trim();
  return <>
    <div className="course-compare-meta"><span>{school} · {course.code}</span>{target && <span className="course-compare-reference">地圖目標</span>}</div>
    <h3>{course.title}</h3>
    <dl>
      <div><dt>開課單位</dt><dd>{course.unit || "未公布"}</dd></div>
      <div><dt>課程層級</dt><dd>{course.level || "未提供"}</dd></div>
      <div><dt>先修與限制</dt><dd>{!prerequisites ? "未提供" : prerequisites === "無先修設定" ? "無先修設定" :
        <details><summary>查看條件</summary><p>{prerequisites}</p></details>}</dd></div>
      <div><dt>學分</dt><dd>{course.credits}</dd></div>
      <div><dt>時間</dt><dd>{course.time || "未公布"}</dd></div>
      <div><dt>授課語言</dt><dd>{course.language}</dd></div>
      {!!course.tags.length && <div><dt>主題</dt><dd>{course.tags.join("、")}</dd></div>}
    </dl>
    {course.summary && <details><summary>課程簡介</summary><p>{course.summary}</p></details>}
  </>;
}
