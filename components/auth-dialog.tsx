"use client";

import { AlertTriangle, LoaderCircle, ShieldCheck, X } from "lucide-react";
import { useState, type FormEvent } from "react";

export type Account = { id: string; email: string; displayName: string; homeSchool?: "NCCU" | "NTHU" };
// Why the dialog opened: only changes the sentence under the title.
export type AuthPurpose = "transcript" | "map" | "login" | "profile";

const authDescriptions: Record<AuthPurpose, string> = {
  map: "使用 Course Compass 帳號登入後，就能儲存和查看學習路徑。",
  transcript: "登入後才能上傳成績單。原始檔只用於辨識，不會存進資料庫。",
  login: "登入後可以上傳成績單、查看修課吉祥物與修課紀錄，也能儲存學習路徑。",
  profile: "登入後就能在個人檔案查看帳號、成績單、吉祥物與修課紀錄。",
};

export function AuthDialog({ close, onAuthenticated, purpose }: {
  close: () => void; onAuthenticated: (user: Account) => void; purpose: AuthPurpose;
}) {
  const [mode, setMode] = useState<"login" | "register">("login");
  const [email, setEmail] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [password, setPassword] = useState("");
  const [status, setStatus] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setSubmitting(true); setStatus("");
    try {
      const response = await fetch(`/api/auth/${mode}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email, password, displayName }) });
      const data = await response.json() as { user?: Account; error?: string };
      if (!response.ok || !data.user) throw new Error(data.error ?? "操作失敗");
      onAuthenticated(data.user);
    } catch (error) { setStatus(error instanceof Error ? error.message : "操作失敗"); }
    finally { setSubmitting(false); }
  };
  return <div className="modal-backdrop" onMouseDown={close}><div className="auth-dialog" onMouseDown={(event) => event.stopPropagation()}>
    <button className="modal-close" aria-label="關閉" onClick={close}><X size={17} /></button>
    <div className="auth-brand"><span><ShieldCheck size={22} /></span><div><p>Course Compass</p><h2>{mode === "login" ? "歡迎回來" : "建立你的 Course Compass 帳號"}</h2></div></div>
    <p className="auth-description">{authDescriptions[purpose]}</p>
    <div className="auth-tabs"><button className={mode === "login" ? "active" : ""} onClick={() => setMode("login")}>登入</button><button className={mode === "register" ? "active" : ""} onClick={() => setMode("register")}>註冊</button></div>
    <form className="auth-form" onSubmit={submit}>
      {mode === "register" && <label><span>顯示名稱</span><input value={displayName} onChange={(event) => setDisplayName(event.target.value)} maxLength={40} required placeholder="例如：小政" /></label>}
      <label><span>Email</span><input type="email" value={email} onChange={(event) => setEmail(event.target.value)} required autoComplete="email" placeholder="name@example.com" /></label>
      <label><span>密碼</span><input type="password" value={password} onChange={(event) => setPassword(event.target.value)} minLength={8} maxLength={128} required autoComplete={mode === "login" ? "current-password" : "new-password"} placeholder="至少 8 個字元" /></label>
      {status && <p className="form-error"><AlertTriangle size={14} />{status}</p>}
      <button className="primary-action" disabled={submitting}>{submitting && <LoaderCircle className="animate-spin" size={16} />}{mode === "login" ? "登入並繼續" : "註冊並繼續"}</button>
    </form>
    <p className="privacy-note"><ShieldCheck size={13} />網站只儲存加鹽後的密碼雜湊。</p>
  </div></div>;
}
