import assert from "node:assert/strict";
import test from "node:test";
import { normalizePlanTerm, parsePlanMeetings, placePlanMeetings, planSectionFromOffering } from "../lib/course-plan.ts";
import { getNccuOfferings } from "../lib/nccu-offerings.ts";

test("decodes the school calendars, including noon, evening, and breaks between periods", () => {
  assert.equal(normalizePlanTerm("11510"), "115-1");
  assert.equal(normalizePlanTerm("115-1"), "115-1");
  assert.deepEqual(parsePlanMeetings("NCCU", "一234三D56五H"), [
    { day: 0, start: 550, end: 720 },
    { day: 2, start: 790, end: 960 },
    { day: 4, start: 1270, end: 1320 },
  ]);
  assert.deepEqual(parsePlanMeetings("NCCU", "二24"), [{ day: 1, start: 550, end: 600 }, { day: 1, start: 670, end: 720 }]);
  assert.deepEqual(parsePlanMeetings("NTHU", "M7M8・R6"), [{ day: 0, start: 930, end: 1040 }, { day: 3, start: 860, end: 910 }]);
  assert.deepEqual(parsePlanMeetings("NCCU", "未定或彈性"), []);
});

test("arranges overlapping classes in adjacent lanes and keeps other semesters out", () => {
  const entries = [
    { courseId: "a", school: "NCCU", term: "115-1", slots: "一D56" },
    { courseId: "b", school: "NTHU", term: "115-1", slots: "M7" },
    { courseId: "c", school: "NCCU", term: "115-1", slots: "一8" },
    { courseId: "d", school: "NCCU", term: "114-2", slots: "一D56" },
    { courseId: "e", school: "NCCU", term: "115-1", slots: "未定或彈性" },
  ];
  const blocks = placePlanMeetings(entries, "115-1");
  assert.deepEqual(blocks.map(({ entry, lane, laneCount, conflict }) => [entry.courseId, lane, laneCount, conflict]), [
    ["a", 0, 2, true], ["b", 1, 2, true], ["c", 0, 1, false],
  ]);
});

test("keeps the selected section's own times, including every meeting within a section", () => {
  const offerings = getNccuOfferings("nccu-000358011").filter((offering) => offering.semester === "115-1");
  const picked = planSectionFromOffering(offerings.find(({ code }) => code === "000358021"));
  assert.equal(picked.slots, "二78E");
  assert.deepEqual(parsePlanMeetings("NCCU", picked.slots), [{ day: 1, start: 970, end: 1140 }]);

  const multiple = getNccuOfferings("nccu-042116031").find(({ semester, code }) => semester === "115-1" && code === "042116031");
  const section = planSectionFromOffering(multiple);
  assert.deepEqual(parsePlanMeetings("NCCU", section.slots).map(({ day }) => day), [1, 3]);
});
