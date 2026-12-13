import assert from "node:assert/strict";
import test from "node:test";

// Live check of /api/learning-path/saved against a running dev server with two accounts. Skipped
// unless SAVED_PATHS_API_BASE (e.g. http://127.0.0.1:5173), SAVED_PATHS_USER_A and SAVED_PATHS_USER_B
// ("email:password") are set, so the normal test run stays offline.
const base = process.env.SAVED_PATHS_API_BASE;
const accounts = [process.env.SAVED_PATHS_USER_A, process.env.SAVED_PATHS_USER_B];
const live = base && accounts.every(Boolean);

class Client {
  cookie = "";
  async call(method, path, body) {
    const response = await fetch(base + path, { method, headers: { "content-type": "application/json", ...(this.cookie ? { cookie: this.cookie } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
    const set = response.headers.getSetCookie?.() ?? [];
    if (set.length) this.cookie = set.map((item) => item.split(";")[0]).join("; ");
    return { status: response.status, data: await response.json().catch(() => ({})) };
  }
  async login(account) {
    const [email, ...rest] = account.split(":");
    assert.equal((await this.call("POST", "/api/auth/login", { email, password: rest.join(":") })).status, 200);
    return this;
  }
}
const result = (extra = {}) => ({
  goal: "我想做 app", school: "NCCU", startTerm: "116-1", semesters: 4, creditCap: 9, skills: [{ name: "程式", keywords: ["程式"], priority: 1 }],
  courses: [{ id: "c1", title: "程式設計" }, { id: "c2", title: "資料結構" }], manualLayout: { terms: { "116-1": ["c2"] }, overflow: ["c1"] }, swaps: [["c1", "c3"]], ...extra,
});

test("saved paths: signed-out requests get 401", { skip: !live }, async () => {
  const anonymous = new Client();
  for (const [method, path] of [["GET", "/api/learning-path/saved"], ["POST", "/api/learning-path/saved"], ["GET", "/api/learning-path/saved/x"], ["PATCH", "/api/learning-path/saved/x"], ["DELETE", "/api/learning-path/saved/x"]]) {
    assert.equal((await anonymous.call(method, path, method === "GET" ? undefined : {})).status, 401, method + " " + path);
  }
});

test("saved paths: create, read, edit and delete stay scoped to the owner", { skip: !live }, async () => {
  const [a, b] = [await new Client().login(accounts[0]), await new Client().login(accounts[1])];
  const created = await a.call("POST", "/api/learning-path/saved", { result: result() });
  assert.equal(created.status, 201);
  const id = created.data.path.id;
  try {
    assert.match(created.data.path.name, /我想做 app · \d{4}-\d{2}-\d{2}/u);
    assert.equal((await a.call("POST", "/api/learning-path/saved", { result: result({ semesters: 99 }) })).status, 400);
    const read = await a.call("GET", "/api/learning-path/saved/" + id);
    assert.deepEqual(read.data.path.result.swaps, [["c1", "c3"]]);
    assert.deepEqual(read.data.path.result.manualLayout.overflow, ["c1"]);
    assert.ok((await a.call("GET", "/api/learning-path/saved")).data.paths.some((path) => path.id === id));
    assert.equal((await b.call("GET", "/api/learning-path/saved")).data.paths.some((path) => path.id === id), false);
    assert.equal((await b.call("GET", "/api/learning-path/saved/" + id)).status, 404);
    assert.equal((await b.call("PATCH", "/api/learning-path/saved/" + id, { name: "hijacked" })).status, 404);
    assert.equal((await b.call("DELETE", "/api/learning-path/saved/" + id)).status, 404);
    const renamed = await a.call("PATCH", "/api/learning-path/saved/" + id, { name: "  新 名稱 " });
    assert.equal(renamed.data.path.name, "新 名稱");
    assert.equal((await a.call("PATCH", "/api/learning-path/saved/" + id, { name: " " })).status, 400);
    assert.equal((await a.call("PATCH", "/api/learning-path/saved/" + id, {})).status, 400);
    const updated = await a.call("PATCH", "/api/learning-path/saved/" + id, { result: result({ courses: [{ id: "c1", title: "程式設計" }], manualLayout: null, swaps: [] }) });
    assert.equal(updated.data.path.courseCount, 1);
    assert.equal(updated.data.path.name, "新 名稱");
  } finally {
    assert.equal((await a.call("DELETE", "/api/learning-path/saved/" + id)).status, 200);
  }
  assert.equal((await a.call("GET", "/api/learning-path/saved/" + id)).status, 404);
});
