import assert from "node:assert/strict";
import test from "node:test";
import continuations from "../data/course-continuations.json" with { type: "json" };
import seed from "../data/course-seed.json" with { type: "json" };
import { buildCourseMapBranches, buildCourseMapContinuations, buildSemesterPlan, getCourseRequirementNotes, getDirectCoursePrerequisite } from "../lib/course-map.ts";

const course = (code, title, properties = {}) => ({
  id: `nccu-${code}`, school: "NCCU", code, title, level: "大學部", domains: [], ...properties,
});
const transcript = (courseCode, courseName, gradeRaw, term = "114-1") => ({ courseCode, courseName, gradeRaw, term });
const sharedDomains = (left, right) => left.domains.filter((domain) => right.domains.includes(domain));

test("compares prerequisite order and keeps an optional prerequisite distinct from a required one", () => {
  const base = course("308003011", "民法概要");
  const other = course("308014001", "民法（一）");
  const followUp = course("308041001", "保險契約法", { level: "研究所",
    prerequisites: "[民法概要(單學期)(修習且及格) 或 民法（一）(單學期)(有修即可)]" });
  const unrelated = course("791023001", "工業物聯網與營運技術安全", { level: "研究所", prerequisites: "無先修設定" });
  const catalog = [base, other, followUp, unrelated];
  assert.deepEqual(getDirectCoursePrerequisite(followUp, base, catalog), {
    alternative: true, conditions: ["單學期・修習且及格"], audience: undefined,
  });
  assert.equal(getDirectCoursePrerequisite(base, followUp, catalog), undefined);
  assert.equal(getDirectCoursePrerequisite(unrelated, base, catalog), undefined);
});

test("uses recommended semesters and returns only the official prerequisite links used by the plan", () => {
  const base = course("308003011", "民法概要");
  const alternative = course("308014001", "民法（一）");
  const insurance = course("308001001", "保險學");
  const followUp = course("308041001", "保險契約法", {
    prerequisites: "[民法概要(單學期)(修習且及格) 或 民法（一）(單學期)(修習且及格)] 及 [保險學(單學期)(修習且及格)]",
  });
  const catalog = [base, alternative, insurance, followUp];
  const recommended = new Map([[followUp.id, 4], [insurance.id, 2], [alternative.id, 3]]);
  const plan = buildSemesterPlan([followUp], catalog, [], recommended);
  assert.deepEqual(plan.semesters.map(([term, entries]) => [term, entries.map(({ course }) => course.id)]), [
    [1, [base.id]], [2, [insurance.id]], [4, [followUp.id]],
  ]);
  assert.deepEqual(plan.edges, [
    { from: base.id, to: followUp.id, alternative: true },
    { from: insurance.id, to: followUp.id, alternative: false },
  ]);
  const withCredit = buildSemesterPlan([followUp], catalog, [transcript(base.code, base.title, "P")], recommended);
  assert.deepEqual(withCredit.edges.map(({ from }) => from), [insurance.id]);
});

test("finds same-school downstream courses while preserving alternatives and other prerequisites", () => {
  const base = course("308003011", "民法概要");
  const namesake = course("209003011", "民法概要");
  const followUp = course("308041001", "保險契約法", {
    prerequisites: "[民法概要(單學期)(有修即可) 或 民法（一）(單學期)(修習且及格)] 及 [保險學(全學年)(修習且及格)]",
  });
  const ambiguous = course("000041001", "專題", { prerequisites: followUp.prerequisites });
  const otherSchool = { ...followUp, id: "nthu-other", school: "NTHU" };
  const relatedOnly = course("308043001", "進階民法概要");
  const results = buildCourseMapContinuations(base, [namesake, followUp, ambiguous, otherSchool, relatedOnly]);

  assert.deepEqual(results.map(({ course, relation }) => [course.id, relation]), [[followUp.id, "official"]]);
  assert.match(results[0].reason, /擇一/);
  assert.deepEqual(results[0].requirements, ["民法概要（單學期・有修即可） 或 民法（一）（單學期・修習且及格）", "保險學（全學年・修習且及格）"]);
  assert.deepEqual(buildCourseMapContinuations(namesake, [base, followUp]), []);
});

test("uses reviewed syllabus extensions for NCCU data structures and prefers an official link for the same course", () => {
  const base = course("306013001", "資料結構");
  const algorithms = course("701788001", "演算法", { prerequisites: "[資料結構(單學期)(修習且及格)]" });
  const databases = course("781008001", "資料庫應用");
  const project = course("703045001", "資訊專題（B）");
  const broadTopic = course("042217001", "AI、性別與勞動");
  const results = buildCourseMapContinuations(base, [project, broadTopic, algorithms, databases]);

  assert.deepEqual(results.map(({ course, relation }) => [course.id, relation]), [
    [algorithms.id, "official"], [databases.id, "extension"], [project.id, "extension"],
  ]);
  assert.match(results[1].reason, /SQL/);
  assert.deepEqual(buildCourseMapContinuations(broadTopic, [base, algorithms, databases]), []);
});

test("shows all three reviewed valuation extensions with their own prerequisites", () => {
  const catalog = seed.records.map(({ course }) => ({ ...course, title: course.titleZh }));
  const valuation = catalog.find(({ id }) => id === "nccu-302767001");
  const results = buildCourseMapContinuations(valuation, catalog);

  assert.deepEqual(results.map(({ course, relation, requirements }) => [course.code, relation, requirements]), [
    ["307864001", "extension", ["財務管理（單學期・修習且及格）"]],
    ["307033001", "extension", ["進階財務管理（單學期・修習且及格）"]],
    ["302768001", "extension", []],
  ]);
  assert.equal(results[2].course.prerequisites, "無先修設定");
});

test("adds catalog suggestions after official and reviewed courses without duplicating a title", () => {
  const base = course("306013001", "資料結構");
  const official = course("308085001", "演算法專題", { prerequisites: "[資料結構(單學期)(修習且及格)]" });
  const reviewed = course("701788001", "演算法");
  const duplicate = course("703011001", official.title);
  const suggestion = { ...course("demo", "資料結構與演算法"), id: "nthu-demo", school: "NTHU" };
  const results = buildCourseMapContinuations(base, [base, official, reviewed, duplicate, suggestion], [
    [official.id, "topic", "資料結構"], [duplicate.id, "topic", "演算法"], [reviewed.id, "topic", "演算法"],
    [suggestion.id, "topic", "資料結構"], ["nccu-missing", "sequence"],
  ]);
  assert.deepEqual(results.map(({ course, relation, match }) => [course.id, relation, match]), [
    [official.id, "official", undefined], [reviewed.id, "extension", undefined], [suggestion.id, "extension", "topic"],
  ]);
  assert.match(results[2].reason, /資料結構/u);
});

test("the generated recommendations refer to distinct courses from both schools in the catalog", () => {
  const byId = new Map(seed.records.map(({ course }) => [course.id, course]));
  const coverage = new Set();
  for (const [id, suggestions] of Object.entries(continuations)) {
    const target = byId.get(id);
    assert.ok(target, id);
    coverage.add(target.school);
    assert.equal(new Set(suggestions.map(([candidate]) => candidate)).size, suggestions.length, id);
    for (const [candidate, match, ...terms] of suggestions) {
      assert.notEqual(candidate, id);
      assert.equal(byId.get(candidate)?.level, target.level, candidate);
      assert.ok(match === "sequence" ? terms.length === 0 : match === "topic" && terms.every(Boolean) && terms.length > 0, candidate);
    }
  }
  assert.deepEqual(coverage, new Set(["NCCU", "NTHU"]));
});

test("resolves the Korean minor sequence separately from same-title major courses", () => {
  const beginner = course("010122001", "初級韓國語");
  const intermediate = course("010123001", "中級韓國語", { prerequisites: "[初級韓國語(單學期)(修習且及格)]" });
  const advanced = course("010923001", "高級韓國語", { prerequisites: "[中級韓國語(單學期)(修習且及格)]" });
  const majorBeginner = course("507026001", beginner.title);
  const majorIntermediate = course("507027001", intermediate.title, { prerequisites: intermediate.prerequisites });
  const majorAdvanced = course("507028001", advanced.title, { prerequisites: advanced.prerequisites });
  const catalog = [majorBeginner, majorIntermediate, majorAdvanced, beginner, intermediate, advanced];

  assert.deepEqual(buildCourseMapBranches(intermediate, catalog, [], sharedDomains)[0].courses, [beginner]);
  assert.deepEqual(buildCourseMapBranches(intermediate, [majorBeginner], [], sharedDomains)[0].courses, []);
  assert.deepEqual(buildCourseMapContinuations(intermediate, catalog).map(({ course }) => course), [advanced]);
  assert.deepEqual(buildCourseMapContinuations(majorIntermediate, catalog).map(({ course }) => course), [majorAdvanced]);
  assert.deepEqual(buildSemesterPlan([advanced], catalog, []).semesters.flatMap(([, items]) => items.map(({ course }) => course)),
    [beginner, intermediate, advanced]);
});

test("links the verified NCCU accounting sequences and their later courses from the catalog", () => {
  const catalog = seed.records.filter(({ course }) => course.school === "NCCU")
    .map(({ course }) => ({ ...course, title: course.titleZh }));
  const byCode = new Map(catalog.map((course) => [course.code, course]));
  const prerequisites = (code) => buildCourseMapBranches(byCode.get(code), catalog, [], () => [])
    .flatMap(({ courses }) => courses.map(({ code }) => code));
  const continuations = (code) => buildCourseMapContinuations(byCode.get(code), catalog)
    .filter(({ relation }) => relation === "official").map(({ course }) => course.code);

  assert.deepEqual(prerequisites("000323011"), ["000314011", "000318011"]);
  assert.equal(continuations("000323011")[0], "000327011");
  assert.ok(!continuations("000323011").includes("010110001"));
  assert.deepEqual(continuations("010100001"), ["010110001", "010120001"]);
  assert.ok(prerequisites("010110001").includes("010100001"));
  for (const code of ["000335011", "303019001", "303021001", "303033001"]) {
    assert.ok(continuations("000327011").includes(code), code);
    assert.ok(prerequisites(code).includes("000327011"), code);
  }

  const plan = buildSemesterPlan([byCode.get("303019001")], catalog, []);
  assert.deepEqual(plan.semesters.flatMap(([, entries]) => entries.map(({ course }) => course.code)),
    ["000314011", "000318011", "000323011", "000327011", "303019001"]);
});

test("parses NCCU's insurance contract law requirements as AND groups with alternatives", () => {
  const target = course("308041001", "保險契約法", {
    prerequisites: "[ 保險學(單學期)(修習且及格)] 及 [ 民法(單學期)(修習且及格) 或 民法概要(單學期)(修習且及格)] 及 [ 人壽保險(單學期)(修習且及格)]",
  });
  const insurance = course("308001001", "保險學");
  const riskCivil = course("308003011", "民法概要");
  const lawCivil = course("000603001", "民法概要");
  const life = course("308016001", "人壽保險");
  const unrelated = course("308020001", "保險學概論");
  const catalog = [lawCivil, riskCivil, life, unrelated, target, insurance];
  const completed = [transcript(insurance.code, insurance.title, "84"), transcript(lawCivil.code, lawCivil.title, "抵免"), transcript(life.code, life.title, "W")];
  const result = buildCourseMapBranches(target, catalog, completed, sharedDomains);
  assert.deepEqual(result.map(({ requirement, conditions, courses, relation, status }) => [requirement, conditions, courses.map((x) => x.code), relation, status]), [
    ["保險學", "單學期・修習且及格", [insurance.code], "official", "passed"],
    ["民法 或 民法概要", "任一門・單學期・修習且及格", [riskCivil.code], "official", "recorded"],
    ["人壽保險", "單學期・修習且及格", [life.code], "official", "no-record"],
  ]);
  assert.equal(new Set(result.map((branch) => branch.key)).size, 3);
});

test("keeps labeled prerequisites when a catalog match is absent or ambiguous", () => {
  const target = course("104400001", "指定專題", { prerequisites: "[ 民法概要(單學期)(有修即可)] 及 [ 程式原理(單學期)(修習且及格)]" });
  const lawCivil = course("000603001", "民法概要");
  const riskCivil = course("308003011", "民法概要");
  const nthuProgramming = course("CS1001", "程式原理", { id: "nthu-cs1001", school: "NTHU" });
  const similarTitle = course("703111001", "程式原理導論");
  const result = buildCourseMapBranches(target, [lawCivil, riskCivil, nthuProgramming, similarTitle], [transcript("", "民法概要", "P")], sharedDomains);
  assert.deepEqual(result.map(({ requirement, courses, status }) => [requirement, courses.length, status]), [
    ["民法概要", 0, "recorded"],
    ["程式原理", 0, "no-record"],
  ]);
});

test("uses a unique departmental prefix for a label without asserting a passing match", () => {
  const target = course("308041001", "保險契約法", { prerequisites: "[民法概要(單學期)(修習且及格)]" });
  const preferred = course("308003011", "民法概要");
  const unrelatedDepartment = course("000603001", "民法概要");
  const [branch] = buildCourseMapBranches(target, [unrelatedDepartment, preferred], [], sharedDomains);
  assert.deepEqual(branch.courses, [preferred]);
  assert.equal(branch.status, "no-record");
  assert.equal(buildCourseMapBranches(target, [unrelatedDepartment, preferred], [transcript(preferred.code, preferred.title, "P")], sharedDomains)[0].status, "passed");
});

test("a passing transcript cannot resolve an ambiguous formal course across departments", () => {
  const target = course("203007001", "國際公法", { prerequisites: "[國際關係(單學期)(修習且及格)]" });
  const offerings = ["000227001", "010117001", "ZU1872001"].map((code) => course(code, "國際關係"));
  const [branch] = buildCourseMapBranches(target, offerings, [transcript("ZU1872001", "國際關係", "91")], sharedDomains);
  assert.deepEqual(branch.courses, []);
  assert.equal(branch.status, "recorded");
});

test("preserves different durations and completion conditions inside one alternative group", () => {
  const target = course("207430001", "土地登記", { prerequisites: "[ 民法（一）(單學期)(有修即可)] 及 [ 民法概要(單學期)(修習且及格) 或 土地法(全學年)(有修即可)]" });
  const branches = buildCourseMapBranches(target, [], [], sharedDomains);
  assert.equal(branches[0].conditions, "單學期・有修即可");
  assert.equal(branches[1].conditions, "任一門：民法概要（單學期・修習且及格）或土地法（全學年・有修即可）");
});

test("keeps whole-year, unverified numeric grades and failed attempts as recorded", () => {
  const target = course("208024001", "進階經濟", { prerequisites: "[ 經濟學(全學年)(修習且及格)] 及 [ 統計學(單學期)(修習且及格)] 及 [ 理論專題(單學期)(修習且及格)]" });
  const economics = course("000219011", "經濟學");
  const unknownLevel = course("208010001", "統計學", { level: undefined });
  const theory = course("208022001", "理論專題");
  const catalog = [economics, unknownLevel, theory];
  const completed = [transcript(economics.code, "經濟學", "P"), transcript(unknownLevel.code, "統計學", "82"), transcript(theory.code, "理論專題", "57")];
  assert.deepEqual(buildCourseMapBranches(target, catalog, completed, sharedDomains).map((branch) => branch.status), ["recorded", "recorded", "recorded"]);
});

test("preserves named course parts and rejects conflicting transcript codes and close titles", () => {
  const target = course("303401001", "商業分析", { prerequisites: "［初級會計學（一）(單學期)(修習且及格)］" });
  const first = course("000314011", "初級會計學(一)");
  const second = course("000315011", "初級會計學（二）");
  const wrong = [transcript(second.code, "初級會計學（一）", "95"), transcript(first.code, "初級會計学簡介", "90")];
  assert.deepEqual(buildCourseMapBranches(target, [first, second], wrong, sharedDomains).map(({ courses, status }) => [courses, status]), [[[first], "no-record"]]);
  assert.equal(buildCourseMapBranches(target, [first, second], [transcript("", "初級會計學（一）", "60")], sharedDomains)[0].status, "passed");
});

test("recognizes a unique exact transcript title when the catalog has no matching section code", () => {
  const target = course("308041001", "保險契約法", { prerequisites: "[保險學(單學期)(修習且及格)]" });
  const insurance = course("308001001", "保險學");
  const attempts = [transcript("308001011", "保險學", "61", "113-1"), transcript(insurance.code, "保險學", "W", "114-1")];
  assert.equal(buildCourseMapBranches(target, [insurance], attempts, sharedDomains)[0].status, "passed");
});

test("skips withdrawal and provisional grades in both official and related maps", () => {
  const target = course("308041001", "保險契約法", { prerequisites: "[保險學(單學期)(修習且及格)]", domains: ["保險"] });
  const insurance = course("308001001", "保險學", { domains: ["保險"] });
  const attempts = [transcript(insurance.code, insurance.title, "Ｗ（退選）"), transcript(insurance.code, insurance.title, "修課中")];
  attempts.push(transcript(insurance.code, insurance.title, "成績未到或無成績"));
  assert.equal(buildCourseMapBranches(target, [insurance], attempts, sharedDomains)[0].status, "no-record");
  assert.equal(buildCourseMapBranches({ ...target, prerequisites: undefined }, [insurance], attempts, sharedDomains)[0].status, "no-record");
});

test("matches a six-digit subject only when the course resolves without a conflicting title", () => {
  const target = course("308041001", "保險契約法", { prerequisites: "[保險學(單學期)(修習且及格)]" });
  const insurance = course("308001001", "保險學");
  const catalog = [insurance];
  assert.equal(buildCourseMapBranches(target, catalog, [transcript("308001", "", "P")], sharedDomains)[0].status, "passed");
  assert.equal(buildCourseMapBranches(target, catalog, [transcript("308001", "保險專題", "P")], sharedDomains)[0].status, "no-record");
});

test("uses only domain-related courses for discovery and prioritizes a matching NCCU transcript", () => {
  const target = course("308100001", "財務專題", { domains: ["經濟", "資料"], prerequisites: "無先修設定" });
  const passed = course("000219001", "經濟學", { domains: ["經濟"] });
  const unrelated = course("201001001", "西洋文學", { domains: ["文學"] });
  const nccu = ["108000001", "108001001", "108002001", "108003001"].map((code) => course(code, `財務應用${code}`, { domains: ["經濟", "資料"] }));
  const nthu = course("CS1001", "資料結構", { id: "nthu-cs1001", school: "NTHU", domains: ["經濟", "資料"] });
  const catalog = [unrelated, ...nccu, nthu, target, passed, passed];
  const records = [transcript(passed.code, passed.title, "86"), transcript(unrelated.code, unrelated.title, "91"), transcript(nthu.code, nthu.title, "85")];
  const result = buildCourseMapBranches(target, catalog, records, sharedDomains);
  assert.equal(result.length, 4);
  assert.equal(result[0].courses[0], passed);
  assert.equal(result[0].status, "passed");
  assert.ok(result.every(({ relation, courses }) => relation === "related" && courses[0] !== target && courses[0] !== unrelated));
  assert.ok(result.some(({ courses, status }) => courses[0] === nthu && status === "no-record"));
  assert.deepEqual(result, buildCourseMapBranches(target, [...catalog].reverse(), records, sharedDomains));
});

test("excludes same-title peers and graduate courses for undergraduate discovery", () => {
  const target = course("308100001", "財務專題（一）", { domains: ["資料"] });
  const peer = course("CS1001", "財務專題(一)", { id: "nthu-cs1001", school: "NTHU", domains: ["資料"] });
  const graduate = course("358111001", "財務研究", { level: "研究所", domains: ["資料"] });
  const related = course("306011001", "財務資料分析", { domains: ["資料"] });
  assert.deepEqual(buildCourseMapBranches(target, [peer, graduate, related], [], sharedDomains).map((branch) => branch.courses[0]), [related]);
});

test("does not force a cross-school result with only one shared domain", () => {
  const target = course("308100001", "財務專題", { domains: ["資料"] });
  const local = ["108000001", "108001001", "108002001", "108003001"].map((code) => course(code, `財務應用${code}`, { domains: ["資料"] }));
  const crossSchool = course("CS1001", "資料結構", { id: "nthu-cs1001", school: "NTHU", domains: ["資料"] });
  assert.deepEqual(buildCourseMapBranches(target, [...local, crossSchool], [], sharedDomains).map((branch) => branch.courses[0]), local);
});

test("never invents a branch from unparsed text or a nonmatching domain", () => {
  const target = course("308041001", "保險契約法", { prerequisites: "[ 保險學(單學期)(修習且及格) 或 民法(單學期)(修" });
  const insurance = course("308001001", "保險學");
  assert.deepEqual(buildCourseMapBranches(target, [target, insurance], [], sharedDomains), []);
});

test("parses NTHU's joined course labels and keeps exclusions outside the prerequisites", () => {
  const nthu = (code, title, prerequisites) => course(code, title, { school: "NTHU", prerequisites });
  const target = nthu("EE3230", "積體電路設計導論",
    "擋修對象 : 大學部\n先修科目 : 電子學一-成績需C-以上電子學-成績需C-以上上述條件任選一科，而且 曾修邏輯設計曾修電路學上述條件一定要有，而且 未修過舊版實驗上述條件一定要有，則不擋修。｜限電機系");
  const catalog = [target, nthu("EE2250", "電子學一"), nthu("EE1001", "邏輯設計"), nthu("EE1002", "電路學"), nthu("EE1003", "舊版實驗")];
  const branches = buildCourseMapBranches(target, catalog, [], sharedDomains);
  assert.deepEqual(branches.map(({ requirement }) => requirement), ["電子學一 或 電子學", "邏輯設計", "電路學"]);
  assert.match(branches[0].conditions, /成績需 C- 以上/);
  assert.deepEqual(getCourseRequirementNotes(target), ["擋修適用對象・大學部", "未修過條件（一定要有）・舊版實驗", "選課限制・限電機系"]);
  const restricted = nthu("EE3231", "專題研究", "限大學部");
  assert.deepEqual(getCourseRequirementNotes(restricted), ["選課限制・限大學部"]);
  assert.deepEqual(buildCourseMapBranches(restricted, catalog, [], sharedDomains).filter(({ relation }) => relation === "official"), []);
});

test("a semester plan follows multiple prerequisite levels and skips a completed prerequisite", () => {
  const first = course("703001001", "基礎");
  const second = course("703002001", "中階", { prerequisites: "[基礎(單學期)(修習且及格)]" });
  const goal = course("703003001", "專題", { prerequisites: "[中階(單學期)(修習且及格)]" });
  const catalog = [first, second, goal];
  const titles = (plan) => plan.semesters.map(([semester, entries]) => [semester, entries.map(({ course }) => course.title)]);
  assert.deepEqual(titles(buildSemesterPlan([goal], catalog, [])), [[1, ["基礎"]], [2, ["中階"]], [3, ["專題"]]]);
  assert.deepEqual(titles(buildSemesterPlan([goal], catalog, [transcript(first.code, first.title, "84")])), [[1, ["中階"]], [2, ["專題"]]]);
});

test("a selectable alternative resolves a cycle, but an unresolved all-year condition still blocks its course", () => {
  const root = course("703001001", "基礎");
  const first = course("703002001", "第一專題", { prerequisites: "[第二專題(單學期)(修習且及格) 或 基礎(單學期)(修習且及格)]" });
  const second = course("703003001", "第二專題", { prerequisites: "[第一專題(單學期)(修習且及格)]" });
  const final = course("703004001", "校外實習", { prerequisites: "[第二專題(單學期)(修習且及格)] 及 [專題研究(全學年)(修習且及格)]" });
  const plan = buildSemesterPlan([final], [root, first, second, final], []);
  assert.deepEqual(plan.semesters.map(([number, items]) => [number, items.map(({ course }) => course.id)]), [
    [1, [root.id]], [2, [first.id]], [3, [second.id]],
  ]);
  assert.match(plan.notes[0], /專題研究（全學年）/);
});
