"use client";

import { ArrowLeft, Check, ClipboardList, Loader2, LogIn, Moon, Network, Sun, UploadCloud } from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { initialTheme, readStoredTheme, type Theme } from "../lib/theme";
import { primaryMascot } from "../lib/nccu-study-profile";
import { PROFILE_TABS, groupRecordsBySemester, parseProfileHash, profileHref, type ProfileTab, type RecordStatus } from "../lib/profile-records";
import type { TranscriptLibrary } from "../lib/transcript-review";
import { HOME_SCHOOL_KEY, schoolNames, type School } from "../lib/home-school";
import { AccountMenu } from "./account-menu";
import { AuthDialog, type Account } from "./auth-dialog";
import { SavedPathsPanel } from "./saved-paths-panel";
import { TranscriptResult } from "./transcript-result";
import { TranscriptDialog } from "./transcript-dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "./ui/tabs";

const statusLabels: Record<RecordStatus, string> = { passed: "通過", failed: "未通過", ungraded: "未計" };
const dateFormat = new Intl.DateTimeFormat("zh-TW", { year: "numeric", month: "2-digit", day: "2-digit" });

function formatDate(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "" : dateFormat.format(date);
}

export function ProfileView({ initialUser, initialLibrary }: { initialUser: Account | null; initialLibrary: TranscriptLibrary | null }) {
  const [user] = useState(initialUser);
  const [library, setLibrary] = useState(initialLibrary);
  const [homeSchool, setHomeSchoolState] = useState<School>(initialUser?.homeSchool ?? "NCCU");
  const [schoolMessage, setSchoolMessage] = useState("");
  const [tab, setTab] = useState<ProfileTab>("account");
  const [theme, setTheme] = useState<Theme>(initialTheme);
  const [authOpen, setAuthOpen] = useState(false);
  const [uploadOpen, setUploadOpen] = useState(false);
  const [busy, setBusy] = useState("");
  const [message, setMessage] = useState("");

  useEffect(() => {
    const syncHash = () => setTab(parseProfileHash(window.location.hash));
    queueMicrotask(() => {
      syncHash();
      setTheme(readStoredTheme(localStorage));
    });
    window.addEventListener("hashchange", syncHash);
    return () => window.removeEventListener("hashchange", syncHash);
  }, []);
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);

  const toggleTheme = () => {
    const next = theme === "light" ? "dark" : "light";
    setTheme(next);
    localStorage.setItem("course-compass-theme", next);
  };
  // 本校 is saved on the account; the AI learning path and the red school badge follow it.
  const changeHomeSchool = async (next: School) => {
    if (next === homeSchool) return;
    const previous = homeSchool;
    setHomeSchoolState(next);
    setSchoolMessage("");
    try {
      const response = await fetch("/api/auth/settings", { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ homeSchool: next }) });
      if (!response.ok) throw new Error();
      try { localStorage.setItem(HOME_SCHOOL_KEY, next); } catch { /* storage is optional */ }
      setSchoolMessage("已儲存");
    } catch {
      setHomeSchoolState(previous);
      setSchoolMessage("儲存失敗，請稍後再試。");
    }
  };
  const changeTab = (value: string) => {
    const next = parseProfileHash(value);
    window.history.replaceState(null, "", profileHref(next));
    setTab(next);
  };
  const logout = async () => {
    await fetch("/api/auth/logout", { method: "POST" });
    window.location.href = "/";
  };

  const active = library?.activeTranscript ?? null;
  const transcripts = library?.transcripts ?? [];
  const records = useMemo(() => groupRecordsBySemester(active?.rows ?? []), [active]);
  const mascot = primaryMascot(library?.profile);

  const manage = async (id: string, init: RequestInit, success: string) => {
    setBusy(id);
    setMessage("");
    try {
      const response = await fetch("/api/transcripts/" + encodeURIComponent(id), init);
      const data = await response.json().catch(() => null) as (TranscriptLibrary & { error?: string }) | null;
      if (!response.ok || !data || data.error) throw new Error(data?.error ?? "操作失敗，請稍後再試。");
      setLibrary(data);
      setMessage(success);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "操作失敗，請稍後再試。");
    } finally {
      setBusy("");
    }
  };

  const goUpload = <button type="button" className="primary-action" onClick={() => setUploadOpen(true)}>
    <UploadCloud size={17} aria-hidden="true" />上傳成績單
  </button>;
  const needTranscript = <div className="profile-empty">
    <p>還沒有成績單。上傳後，這裡就會顯示你的修課紀錄與吉祥物。</p>
    <button type="button" className="primary-action" onClick={() => changeTab("transcripts")}>前往成績單</button>
  </div>;

  return <main className="app-shell min-h-screen">
    <header className="site-header sticky top-0 z-40 border-b backdrop-blur-xl">
      <div className="mx-auto flex max-w-[1500px] items-center gap-4 px-4 py-3 sm:px-6 lg:px-8">
        <Link className="flex items-center gap-3" href="/">
          <span className="brand-mark grid h-10 w-10 place-items-center rounded-2xl text-white shadow-sm"><Network size={19} /></span>
          <span className="text-left text-[15px] font-bold tracking-[0.08em]">Course Compass</span>
        </Link>
        <button aria-label={theme === "light" ? "切換暗夜主題" : "切換亮色主題"} className="theme-toggle ml-auto" onClick={toggleTheme}>
          {theme === "light" ? <Moon size={17} /> : <Sun size={17} />}<span className="hidden lg:inline">{theme === "light" ? "暗夜" : "亮色"}</span>
        </button>
        <AccountMenu account={user} mascot={mascot} onLogin={() => setAuthOpen(true)} onLogout={logout} />
      </div>
    </header>

    <div className="profile-page mx-auto max-w-5xl px-4 pb-24 pt-6 sm:px-6">
      <Link className="mb-4 inline-flex items-center gap-2 text-sm font-semibold underline underline-offset-4" href="/"><ArrowLeft size={16} />返回課程探索</Link>
      <h1 className="text-2xl font-extrabold">我的檔案</h1>

      {!user ? <section className="profile-card mt-5" aria-labelledby="profile-login-title">
        <h2 id="profile-login-title" className="text-lg font-bold">登入後查看你的檔案</h2>
        <p className="mt-1 text-sm">登入後可以管理帳號、上傳成績單、查看修課吉祥物與修課紀錄。</p>
        <button type="button" className="primary-action mt-4" onClick={() => setAuthOpen(true)}><LogIn size={16} aria-hidden="true" />登入 / 註冊</button>
      </section> : <Tabs value={tab} onValueChange={changeTab} className="mt-5">
        <TabsList className="profile-tabs grid h-auto group-data-[orientation=horizontal]/tabs:h-auto w-full grid-cols-2 gap-1 sm:inline-flex sm:w-fit" aria-label="個人檔案分頁">
          {PROFILE_TABS.map(({ id, label }) => <TabsTrigger key={id} value={id} className="h-9 flex-none px-3">{label}</TabsTrigger>)}
        </TabsList>

        <TabsContent value="account" className="mt-3">
          <section className="profile-card" aria-labelledby="profile-account-title">
            <h2 id="profile-account-title" className="text-lg font-bold">帳號資訊</h2>
            <dl className="profile-facts mt-3">
              <div><dt>顯示名稱</dt><dd>{user.displayName}</dd></div>
              <div><dt>Email</dt><dd>{user.email}</dd></div>
              <div><dt>成績單</dt><dd>{transcripts.length} 份{active ? "，使用中：" + active.fileName : ""}</dd></div>
            </dl>
            <fieldset className="mt-4 grid gap-2" data-home-school>
              <legend className="text-sm font-bold">本校</legend>
              <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="本校">
                {(["NCCU", "NTHU"] as const).map((school) => <label key={school} className="home-school-option" data-selected={homeSchool === school}>
                  <input type="radio" name="home-school" value={school} checked={homeSchool === school} onChange={() => void changeHomeSchool(school)} />
                  {schoolNames[school]}
                </label>)}
              </div>
              <p className="text-sm text-[var(--subtle-text)]">AI 學習路徑會優先從本校挑課；開啟「納入外校課程」時，另一所學校的課會在課程方塊上標示紅色校名。預設是政大。</p>
              {schoolMessage && <p className="text-sm font-bold" role="status">{schoolMessage}</p>}
            </fieldset>
            <p className="mt-3 text-sm text-[var(--subtle-text)]">目前還不支援修改顯示名稱、Email 或密碼。</p>
            <button type="button" className="secondary-action mt-4" onClick={logout}>登出</button>
          </section>
        </TabsContent>

        <TabsContent value="transcripts" className="mt-3">
          <section className="profile-card" aria-labelledby="profile-transcripts-title">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 id="profile-transcripts-title" className="text-lg font-bold">成績單</h2>
                <p className="mt-1 text-sm">上傳 JSON 匯出檔或掃描檔（辨識後可修正）。AI 學習路徑與課程地圖使用「使用中」的那一份。</p>
              </div>
              {goUpload}
            </div>
            {message && <p className="mt-3 text-sm font-bold" role="status">{message}</p>}
            {transcripts.length === 0 ? <div className="profile-empty mt-4"><p>還沒有上傳過成績單。</p></div> : <ul className="profile-transcripts mt-4">
              {transcripts.map((item) => {
                const isActive = item.id === active?.id;
                return <li key={item.id} data-active={isActive}>
                  <div className="min-w-0">
                    <strong className="block truncate" title={item.fileName}>{item.fileName}</strong>
                    <span className="text-xs text-[var(--subtle-text)]">
                      {item.rowCount} 筆課程{item.homeDepartment ? "・" + item.homeDepartment : ""}{item.admissionYear ? "・" + item.admissionYear + " 入學" : ""}・{formatDate(item.createdAt)}
                    </span>
                  </div>
                  {isActive && <span className="transcript-source-badge" role="status"><Check size={14} aria-hidden="true" />使用中</span>}
                  <div className="profile-transcript-actions">
                    {!isActive && <button type="button" disabled={Boolean(busy)} onClick={() => void manage(item.id, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ active: true }) }, "已改用「" + item.fileName + "」。")}>
                      {busy === item.id ? <Loader2 size={13} className="animate-spin" aria-hidden="true" /> : null}設為使用中</button>}
                    <a href={"/transcripts/" + encodeURIComponent(item.id)}>查看分析</a>
                    <button type="button" className="profile-delete" disabled={Boolean(busy)} onClick={() => {
                      if (window.confirm("確定要刪除「" + item.fileName + "」嗎？這個動作無法復原。")) void manage(item.id, { method: "DELETE" }, "已刪除「" + item.fileName + "」。");
                    }}>刪除</button>
                  </div>
                </li>;
              })}
            </ul>}
            <p className="mt-3 text-xs text-[var(--subtle-text)]">要重新命名成績單，可以在上傳視窗的歷史紀錄裡編輯。</p>
          </section>
        </TabsContent>

        <TabsContent value="paths" className="mt-3">
          <SavedPathsPanel />
        </TabsContent>

        <TabsContent value="records" className="mt-3">
          <section className="profile-card" aria-labelledby="profile-records-title">
            <h2 id="profile-records-title" className="flex items-center gap-2 text-lg font-bold"><ClipboardList size={18} aria-hidden="true" />我的修課紀錄</h2>
            {!active ? needTranscript : <>
              <div className="profile-analysis mt-3">
                {library?.profile
                  ? <TranscriptResult profile={library.profile} fileName={active.fileName} homeDepartment={active.homeDepartment ?? ""} admissionYear={active.admissionYear ?? ""} />
                  : <p className="text-sm">目前無法讀取修課分析。</p>}
              </div>
              <h3 className="mt-6 text-base font-bold">各學期修課紀錄</h3>
              <p className="mt-1 text-sm">資料來自使用中的成績單「{active.fileName}」。</p>
              <dl className="profile-totals mt-3">
                <div><dt>修課數</dt><dd>{records.totals.courses}</dd></div>
                <div><dt>學期數</dt><dd>{records.totals.semesters}</dd></div>
                <div><dt>修習學分</dt><dd>{records.totals.attemptedCredits}</dd></div>
                <div><dt>實得學分</dt><dd>{records.totals.earnedCredits}</dd></div>
                <div><dt>加權平均</dt><dd>{records.totals.average ?? "—"}</dd></div>
              </dl>
              {records.semesters.map((semester) => <section key={semester.term || "unknown"} className="mt-5" aria-label={semester.label}>
                <h3 className="flex flex-wrap items-baseline justify-between gap-2 text-base font-bold">
                  <span>{semester.label}</span>
                  <span className="text-xs font-normal text-[var(--subtle-text)]">
                    {semester.courses.length} 門・修習 {semester.attemptedCredits} 學分・實得 {semester.earnedCredits} 學分{semester.average !== null ? "・平均 " + semester.average : ""}
                  </span>
                </h3>
                <div className="overflow-x-auto">
                  <table className="transcript-result-grid">
                    <thead><tr><th scope="col">科目</th><th scope="col">學分</th><th scope="col">成績</th><th scope="col">狀態</th></tr></thead>
                    <tbody>{semester.courses.map((course) => <tr key={course.id}>
                      <td>{course.courseName}{course.courseCode && <small>{course.courseCode}</small>}</td>
                      <td>{course.credits ?? "—"}</td><td>{course.gradeRaw || "—"}</td><td>{statusLabels[course.status]}</td>
                    </tr>)}</tbody>
                  </table>
                </div>
              </section>)}
            </>}
          </section>
        </TabsContent>
      </Tabs>}
    </div>

    {authOpen && <AuthDialog purpose="profile" close={() => setAuthOpen(false)} onAuthenticated={() => window.location.reload()} />}
    {uploadOpen && user && <TranscriptDialog displayName={user.displayName} close={() => setUploadOpen(false)} library={library ?? undefined}
      onLibraryChange={(next) => { setLibrary(next); setMessage(""); }} />}
  </main>;
}
