// Request scenarios for tests/load/load.mjs. Each scenario returns { url, init } per request;
// `setup` runs once before the load starts (for example to create a logged-in user).
const json = (body, extra = {}) => ({
  method: "POST",
  headers: { "content-type": "application/json", ...extra },
  body: JSON.stringify(body),
});

export async function registerUser(base, tag = "load") {
  const email = `${tag}-${Date.now()}-${Math.random().toString(36).slice(2)}@example.test`;
  const res = await fetch(`${base}/api/auth/register`, json({ email, displayName: "Load", password: "load-test-password" }));
  if (res.status !== 201) throw new Error(`register failed: ${res.status} ${await res.text()}`);
  const cookie = res.headers.get("set-cookie")?.split(";")[0];
  return { email, cookie };
}

const COURSE_IDS = ["nccu-000211011", "nccu-000217001", "nccu-000218001", "nthu-aes-4501"];
const QUERIES = ["程式", "統計", "machine learning", "會計", "經濟", "微積分", "資料結構", "心理"];
const LONG_QUERY = "資料 分析 程式 設計 統計 機器";
const CONCEPTS = ["我想做 APP", "想學資料科學", "我想當產品經理", "想了解金融科技", "想做遊戲"];

function transcriptRows(count) {
  return Array.from({ length: count }, (_, i) => ({
    term: `${110 + Math.floor(i / 20)}-${(i % 2) + 1}`, courseCode: String(100000 + i),
    courseName: `測試課程 ${i}`, credits: 3, gradeRaw: String(60 + (i % 40)), confidence: 0.9,
  }));
}

export const scenarios = {
  // Pages
  home: { request: (b) => ({ url: `${b}/` }) },
  profilePage: { setup: (b) => registerUser(b), request: (b, c) => ({ url: `${b}/profile`, init: { headers: { cookie: c.cookie } } }) },

  // Course catalog (D1)
  bootstrapGet: { request: (b) => ({ url: `${b}/api/courses/bootstrap` }) },
  coursesList: { request: (b, _c, n) => ({ url: `${b}/api/courses?page=${(n % 20) + 1}` }) },
  coursesFull500: { request: (b, _c, n) => ({ url: `${b}/api/courses?pageSize=500&page=${(n % 10) + 1}` }) },
  coursesSearch: { request: (b, _c, n) => ({ url: `${b}/api/courses?q=${encodeURIComponent(QUERIES[n % QUERIES.length])}` }) },
  coursesSearchLong: { request: (b) => ({ url: `${b}/api/courses?q=${encodeURIComponent(LONG_QUERY)}&pageSize=500` }) },
  coursesFilter: { request: (b) => ({ url: `${b}/api/courses?school=NCCU&level=${encodeURIComponent("大學部")}&language=${encodeURIComponent("英文")}` }) },
  courseDetail: { request: (b, _c, n) => ({ url: `${b}/api/courses/${COURSE_IDS[n % COURSE_IDS.length]}` }) },
  courseDetailMissing: { request: (b, _c, n) => ({ url: `${b}/api/courses/does-not-exist-${n}` }) },

  // In-memory concept search
  semantic: { request: (b, _c, n) => ({ url: `${b}/api/semantic-search`, init: json({ query: CONCEPTS[n % CONCEPTS.length] }) }) },
  semantic500: { request: (b, _c, n) => ({ url: `${b}/api/semantic-search`, init: json({ query: CONCEPTS[n % CONCEPTS.length], page: 1, pageSize: 500 }) }) },

  // Accounts (scrypt)
  register: { request: (b, _c, n, w) => ({ url: `${b}/api/auth/register`, init: json({ email: `r-${Date.now()}-${w}-${n}@example.test`, displayName: "R", password: "load-test-password" }) }) },
  loginOk: { setup: (b) => registerUser(b), request: (b, c) => ({ url: `${b}/api/auth/login`, init: json({ email: c.email, password: "load-test-password" }) }) },
  loginBad: { setup: (b) => registerUser(b), request: (b, c) => ({ url: `${b}/api/auth/login`, init: json({ email: c.email, password: "wrong-password-123" }) }) },
  loginUnknown: { request: (b, _c, n) => ({ url: `${b}/api/auth/login`, init: json({ email: `nobody-${n}@example.test`, password: "whatever-123" }) }) },
  me: { setup: (b) => registerUser(b), request: (b, c) => ({ url: `${b}/api/auth/me`, init: { headers: { cookie: c.cookie } } }) },

  // Saved maps (D1 writes)
  mapsCreate: { setup: (b) => registerUser(b), request: (b, c, n) => ({ url: `${b}/api/maps`, init: json({ name: `map ${n}`, payload: { courses: COURSE_IDS, n } }, { cookie: c.cookie }) }) },
  mapsList: { setup: (b) => registerUser(b), request: (b, c) => ({ url: `${b}/api/maps`, init: { headers: { cookie: c.cookie } } }) },

  // Transcripts (D1 batch writes, 300 rows each)
  transcriptSave300: { setup: (b) => registerUser(b), request: (b, c) => ({ url: `${b}/api/transcripts`, init: json({ fileName: "load.pdf", fileType: "application/pdf", rows: transcriptRows(300) }, { cookie: c.cookie }) }) },
  transcriptSummary: { setup: (b) => registerUser(b), request: (b, c) => ({ url: `${b}/api/transcripts?summary=1`, init: { headers: { cookie: c.cookie } } }) },

  // OpenAI-backed routes, exercised only up to the point before any upstream call
  aiNoKey: { request: (b) => ({ url: `${b}/api/learning-path/ai`, init: json({ goal: "我想做 APP" }) }) },
  ocrNoLogin: { request: (b) => ({ url: `${b}/api/ocr/transcript`, init: { method: "POST", body: new FormData() } }) },
};

// Mixed read traffic resembling browsing: home, detail, list, keyword and concept search, session.
const MIX = ["home", "courseDetail", "courseDetail", "coursesList", "coursesSearch", "semantic", "me", "transcriptSummary"];
scenarios.mixed = {
  setup: (b) => registerUser(b, "mixed"),
  request: (b, c, n, w) => {
    const r = scenarios[MIX[n % MIX.length]].request(b, c, Math.floor(n / MIX.length), w);
    return { url: r.url, init: { ...r.init, headers: { ...r.init?.headers, cookie: c.cookie } } };
  },
};
scenarios.staticAsset = { request: (b) => ({ url: `${b}/_next/static/chunks/framework-D_rUT4EX.js` }) };
scenarios.notFound = { request: (b, _c, n) => ({ url: `${b}/no-such-page-${n}` }) };
