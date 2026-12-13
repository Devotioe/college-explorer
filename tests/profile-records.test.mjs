import assert from "node:assert/strict";
import test from "node:test";
import {
  ACCOUNT_MENU_ITEMS, PROFILE_TABS, accountInitials, gradeStatus, groupRecordsBySemester, parseProfileHash, profileHref, termLabel,
} from "../lib/profile-records.ts";

test("profile hash picks a tab and falls back to the account tab", () => {
  assert.equal(parseProfileHash("#records"), "records");
  assert.equal(parseProfileHash("transcripts"), "transcripts");
  for (const bad of ["", "#nope", null, undefined, "#Records"]) assert.equal(parseProfileHash(bad), "account");
  assert.equal(profileHref("records"), "/profile#records");
  // the old 我的吉祥物 link still opens the merged tab
  assert.equal(parseProfileHash("#mascot"), "records");
  assert.equal(parseProfileHash("mascot"), "records");
});

test("every menu entry points at an existing tab, in the order the user asked for", () => {
  assert.deepEqual(ACCOUNT_MENU_ITEMS.map(({ label }) => label), ["我的檔案", "上傳成績單", "我的修課紀錄", "我的學習路徑"]);
  for (const { href, id } of ACCOUNT_MENU_ITEMS) {
    assert.equal(parseProfileHash(href.split("#")[1]), id);
    assert.ok(PROFILE_TABS.some((tab) => tab.id === id));
  assert.deepEqual(PROFILE_TABS.map(({ label }) => label), ["帳號資訊", "成績單", "我的修課紀錄", "我的學習路徑"]);
  }
});

test("avatar initials", () => {
  assert.equal(accountInitials("AI路徑測試"), "A");
  assert.equal(accountInitials("小政"), "小");
  assert.equal(accountInitials("王大明"), "王");
  assert.equal(accountInitials("Devo Chen"), "DC");
  assert.equal(accountInitials("devo"), "DE");
  assert.equal(accountInitials("", "ai-path-test@example.test"), "AP");
  assert.equal(accountInitials("  ", null), "?");
  assert.equal(accountInitials(undefined), "?");
});

test("grade statuses", () => {
  for (const grade of ["60", "85.5", "A+", "B", "d", "通過", "抵免", "免修", "P"]) assert.equal(gradeStatus(grade), "passed", grade);
  for (const grade of ["59", "0", "F", "E", "不通過", "不及格", "NP"]) assert.equal(gradeStatus(grade), "failed", grade);
  for (const grade of ["", "退選", "W", "IP", "未登錄", "???"]) assert.equal(gradeStatus(grade), "ungraded", grade);
});

test("term labels", () => {
  assert.equal(termLabel("114-1"), "114 學年度上學期");
  assert.equal(termLabel("113-2"), "113 學年度下學期");
  assert.equal(termLabel("113-3"), "113 學年度暑期");
  assert.equal(termLabel("abc"), "abc");
  assert.equal(termLabel(" "), "未標示學期");
});

const row = (id, term, name, credits, gradeRaw) => ({ id, term, courseCode: "", courseName: name, credits, gradeRaw });

test("records group by semester with credits, average and totals", () => {
  const { semesters, totals } = groupRecordsBySemester([
    row("a", "114-2", "人機介面", 3, "90"),
    row("b", "114-1", "程式設計", 3, "85"),
    row("c", "114-1", "計算機程式設計（一）", 3, "78"),
    row("d", "114-2", "經濟學", 3, "50"),
    row("e", "114-2", "體育", 0, "通過"),
    row("f", "114-2", "選修", 2, "退選"),
  ]);
  assert.deepEqual(semesters.map(({ term }) => term), ["114-1", "114-2"]);
  assert.equal(semesters[0].label, "114 學年度上學期");
  assert.deepEqual([semesters[0].attemptedCredits, semesters[0].earnedCredits, semesters[0].average], [6, 6, 81.5]);
  // failed credits count as attempted but not earned; withdrawn courses count as neither
  assert.deepEqual([semesters[1].attemptedCredits, semesters[1].earnedCredits, semesters[1].average], [6, 3, 70]);
  assert.deepEqual(semesters[1].courses.map(({ id }) => id), ["a", "d", "e", "f"]);
  assert.deepEqual(totals, { courses: 6, semesters: 2, attemptedCredits: 12, earnedCredits: 9, average: 75.75 });
});

test("empty input, unknown terms last, null credits tolerated", () => {
  assert.deepEqual(groupRecordsBySemester([]), { semesters: [], totals: { courses: 0, semesters: 0, attemptedCredits: 0, earnedCredits: 0, average: null } });
  const { semesters } = groupRecordsBySemester([row("a", "", "未知", null, "80"), row("b", "113-1", "已知", 2, "A")]);
  assert.deepEqual(semesters.map(({ term }) => term), ["113-1", ""]);
  assert.equal(semesters[1].label, "未標示學期");
  assert.equal(semesters[1].average, null);
  assert.equal(semesters[0].average, null);
});
