export type PlanSchool = "NCCU" | "NTHU";
export type Meeting = { day: number; start: number; end: number };
export type PlanEntry = { courseId: string; school: PlanSchool; title: string; code: string; term: string; teacher: string; slots: string };
export type PlanSection = Pick<PlanEntry, "code" | "term" | "teacher" | "slots">;

const nccuStarts = { A: 370, B: 430, 1: 490, 2: 550, 3: 610, 4: 670, C: 730, D: 790, 5: 850, 6: 910, 7: 970, 8: 1030, E: 1090, F: 1150, G: 1210, H: 1270 };
const nthuStarts = { 1: 480, 2: 540, 3: 610, 4: 670, n: 730, 5: 800, 6: 860, 7: 930, 8: 990, 9: 1050, a: 1110, b: 1170, c: 1230, d: 1290 };
export const weekdayLabels = ["週一", "週二", "週三", "週四", "週五", "週六", "週日"];
export const nccuGridPeriods = Object.entries(nccuStarts).sort((a, b) => a[1] - b[1]);

export function normalizePlanTerm(value: string) {
  const match = value.trim().match(/^(\d{2,3})(?:-([12])|([12])0)$/u);
  return match ? `${match[1]}-${match[2] ?? match[3]}` : "";
}

export function planSectionFromOffering(offering: { semester: string; code: string; teacher: string; slots?: string; schedule: string | null }): PlanSection | undefined {
  const term = normalizePlanTerm(offering.semester);
  return term ? { term, code: offering.code, teacher: offering.teacher, slots: offering.slots ?? offering.schedule ?? "" } : undefined;
}

export function formatPlanTime(minutes: number) {
  return `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
}

function expandPeriods(value: string, school: PlanSchool, day: number) {
  const starts: Record<string, number> = school === "NCCU" ? nccuStarts : nthuStarts;
  return [...value].map((period) => ({ day, start: starts[period], end: starts[period] + 50 }));
}

export function parsePlanMeetings(school: PlanSchool, value: string): Meeting[] {
  const compact = value.normalize("NFKC").replace(/[\s、，,;；/・·]+/gu, "");
  const periods = school === "NCCU"
    ? /([一二三四五六日])([1-8A-H]+)/gu
    : /([MTWRFSU])([1-9nabcd])/gu;
  const codes = [...(school === "NCCU" ? compact.toUpperCase() : compact.replace(/[NABCD]/g, (c) => c.toLowerCase())).matchAll(periods)];
  const days = school === "NCCU" ? "一二三四五六日" : "MTWRFSU";
  const acceptsCodes = codes.length && codes.map(([part]) => part).join("").length === compact.length;
  if (acceptsCodes) {
    const meetings = codes.flatMap(([, day, slots]) => expandPeriods(slots, school, days.indexOf(day)));
    const blocks: Meeting[] = [];
    for (const meeting of meetings.sort((a, b) => a.day - b.day || a.start - b.start)) {
      const last = blocks.at(-1);
      if (last && last.day === meeting.day && meeting.start <= last.end + 20) last.end = Math.max(last.end, meeting.end);
      else blocks.push(meeting);
    }
    return blocks;
  }
  const times = /(?:[週周]|星期)?([一二三四五六日])(\d{1,2}):(\d{2})[–—~～-](\d{1,2}):(\d{2})/gu;
  const explicit = [...compact.matchAll(times)];
  if (explicit.map(([part]) => part).join("") !== compact) return [];
  return explicit.flatMap(([, day, hour, minute, endHour, endMinute]) => {
    const start = +hour * 60 + +minute;
    const end = +endHour * 60 + +endMinute;
    return +minute < 60 && +endMinute < 60 && start < end && end <= 1440
      ? [{ day: "一二三四五六日".indexOf(day), start, end }] : [];
  });
}

export function describeMeetings(meetings: readonly Meeting[]) {
  return meetings.map(({ day, start, end }) => `${weekdayLabels[day]} ${formatPlanTime(start)}–${formatPlanTime(end)}`).join("、");
}

export function readPlanEntries(raw: string | null): PlanEntry[] {
  try {
    const entries: unknown = JSON.parse(raw ?? "[]");
    return Array.isArray(entries) ? entries.filter((item): item is PlanEntry =>
      item && ["NCCU", "NTHU"].includes(item.school)
      && ["courseId", "title", "code", "term", "teacher", "slots"].every((field) => typeof item[field] === "string")
      && Boolean(normalizePlanTerm(item.term))) : [];
  } catch { return []; }
}

export function placePlanMeetings(entries: readonly PlanEntry[], term: string) {
  const meetings = entries.filter((entry) => entry.term === term).flatMap((entry) =>
    parsePlanMeetings(entry.school, entry.slots).map((span) => ({ ...span, entry, lane: 0, laneCount: 1, conflict: false })),
  ).sort((a, b) => a.day - b.day || a.start - b.start || b.end - a.end);
  let group: typeof meetings = [];
  let lanes: number[] = [];
  let end = 0;
  for (const meeting of meetings) {
    if (meeting.day !== group[0]?.day || meeting.start >= end) {
      group.forEach((item) => { item.laneCount = lanes.length; });
      group = [];
      lanes = [];
      end = 0;
    }
    let lane = lanes.findIndex((time) => time <= meeting.start);
    if (lane < 0) lane = lanes.length;
    for (const item of group) {
      if (item.end <= meeting.start || item.entry.courseId === meeting.entry.courseId) continue;
      item.conflict = true;
      meeting.conflict = true;
    }
    meeting.lane = lane;
    lanes[lane] = meeting.end;
    group.push(meeting);
    end = Math.max(end, meeting.end);
  }
  group.forEach((item) => { item.laneCount = lanes.length; });
  return meetings;
}
