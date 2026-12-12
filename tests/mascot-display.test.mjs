import assert from "node:assert/strict";
import test from "node:test";
import { departmentMascots } from "../lib/nccu-study-profile.ts";
import { primaryMascot, profileMascots } from "../lib/nccu-study-profile.ts";

test("a single leading department gives one mascot", () => {
  const profile = { departments: [{ name: "資訊科學系", count: 3 }, { name: "經濟學系", count: 1 }] };
  assert.deepEqual(profileMascots(profile).map(({ name, label }) => [name, label]), [["資訊科學系", departmentMascots["資訊科學系"].label]]);
  assert.equal(primaryMascot(profile).name, "資訊科學系");
});

test("tied top departments give all their mascots, in department order, and the avatar uses the first", () => {
  const profile = { departments: [{ name: "創新國際學院學士班", count: 1 }, { name: "資訊管理學系", count: 1 }, { name: "經濟學系", count: 0 }] };
  assert.deepEqual(profileMascots(profile).map(({ name }) => name), ["創新國際學院學士班", "資訊管理學系"]);
  assert.equal(primaryMascot(profile).name, "創新國際學院學士班");
});

test("four-way ties, empty profiles and departments without a mascot", () => {
  const four = { departments: ["創新國際學院學士班", "經濟學系", "資訊科學系", "數位內容與科技學士學位學程"].map((name) => ({ name, count: 1 })) };
  assert.equal(profileMascots(four).length, 4);
  assert.deepEqual(profileMascots(null), []);
  assert.deepEqual(profileMascots({ departments: [] }), []);
  assert.equal(primaryMascot(undefined), null);
  assert.deepEqual(profileMascots({ departments: [{ name: "不存在的系", count: 2 }] }), []);
});
