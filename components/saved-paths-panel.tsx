"use client";

import { Check, Loader2, Pencil, Route, Trash2, X } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { formatPathTime, type SavedPathMeta } from "../lib/ai-learning-path-saved";

// 我的學習路徑: the signed-in user's saved AI paths. Opening one goes to the learning path view
// ("/?view=map&path=<id>"), which loads it for viewing and editing.
export function SavedPathsPanel() {
  const [paths, setPaths] = useState<SavedPathMeta[] | null>(null);
  const [message, setMessage] = useState("");
  const [editing, setEditing] = useState<{ id: string; name: string } | null>(null);
  const [busy, setBusy] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    queueMicrotask(async () => {
      try {
        const response = await fetch("/api/learning-path/saved", { signal: controller.signal });
        const data = await response.json().catch(() => null) as { paths?: SavedPathMeta[]; error?: string } | null;
        if (!response.ok || !data?.paths) throw new Error(data?.error ?? "目前無法讀取已儲存的學習路徑。");
        setPaths(data.paths);
      } catch (error) {
        if (!controller.signal.aborted) {
          setMessage(error instanceof Error ? error.message : "目前無法讀取已儲存的學習路徑。");
          setPaths([]);
        }
      }
    });
    return () => controller.abort();
  }, []);

  const rename = async (id: string, name: string) => {
    if (!name.trim()) return;
    setBusy(id);
    setMessage("");
    try {
      const response = await fetch("/api/learning-path/saved/" + encodeURIComponent(id), {
        method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ name }),
      });
      const data = await response.json().catch(() => null) as { path?: SavedPathMeta; error?: string } | null;
      if (!response.ok || !data?.path) throw new Error(data?.error ?? "重新命名失敗，請稍後再試。");
      const renamed = data.path;
      setPaths((current) => (current ?? []).map((path) => path.id === id ? renamed : path));
      setEditing(null);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "重新命名失敗，請稍後再試。");
    } finally {
      setBusy("");
    }
  };

  const remove = async (path: SavedPathMeta) => {
    if (!window.confirm("確定要刪除「" + path.name + "」嗎？這個動作無法復原。")) return;
    setBusy(path.id);
    setMessage("");
    try {
      const response = await fetch("/api/learning-path/saved/" + encodeURIComponent(path.id), { method: "DELETE" });
      if (!response.ok && response.status !== 404) throw new Error();
      setPaths((current) => (current ?? []).filter(({ id }) => id !== path.id));
      setMessage("已刪除「" + path.name + "」。");
    } catch {
      setMessage("刪除失敗，請稍後再試。");
    } finally {
      setBusy("");
    }
  };

  return <section className="profile-card" aria-labelledby="profile-paths-title">
    <h2 id="profile-paths-title" className="flex items-center gap-2 text-lg font-bold"><Route size={18} aria-hidden="true" />我的學習路徑</h2>
    <p className="mt-1 text-sm">在學習路徑頁按「儲存」的 AI 學習路徑會放在這裡，包含你手動調整的順序與換掉的課。開啟後可以繼續檢視與編輯。</p>
    {message && <p className="mt-3 text-sm font-bold" role="status">{message}</p>}
    {paths === null ? <p className="mt-4 flex items-center gap-2 text-sm"><Loader2 size={15} className="animate-spin" aria-hidden="true" />讀取中…</p>
      : paths.length === 0 ? <div className="profile-empty mt-4">
        <p>還沒有儲存過學習路徑。到學習路徑頁產生一條，再按「儲存」。</p>
        <Link className="primary-action" href="/?view=map">前往學習路徑</Link>
      </div> : <ul className="profile-transcripts mt-4" aria-label="已儲存的學習路徑">
        {paths.map((path) => <li key={path.id} data-path-id={path.id}>
          <div className="min-w-0">
            {editing?.id === path.id
              ? <form className="flex items-center gap-2" onSubmit={(event) => { event.preventDefault(); void rename(path.id, editing.name); }}>
                <input aria-label="新的路徑名稱" autoFocus maxLength={80} value={editing.name} onChange={(event) => setEditing({ id: path.id, name: event.target.value })}
                  className="min-w-0 flex-1 rounded-lg border border-[var(--border)] bg-[var(--surface-2)] p-1.5 text-sm font-bold" />
                <button type="submit" aria-label="儲存名稱" disabled={busy === path.id || !editing.name.trim()}><Check size={16} aria-hidden="true" /></button>
                <button type="button" aria-label="取消改名" onClick={() => setEditing(null)}><X size={16} aria-hidden="true" /></button>
              </form>
              : <strong className="block truncate" title={path.name}>{path.name}</strong>}
            <span className="block truncate text-xs text-[var(--subtle-text)]" title={path.goal}>目標：{path.goal}</span>
            <span className="text-xs text-[var(--subtle-text)]">{path.semesters} 學期・{path.courseCount} 門課・更新於 {formatPathTime(path.updatedAt)}</span>
          </div>
          <div className="profile-transcript-actions">
            <a href={"/?view=map&path=" + encodeURIComponent(path.id)}>開啟</a>
            <button type="button" disabled={busy === path.id} onClick={() => setEditing({ id: path.id, name: path.name })}><Pencil size={13} aria-hidden="true" /> 重新命名</button>
            <button type="button" className="profile-delete" disabled={busy === path.id} onClick={() => void remove(path)}><Trash2 size={13} aria-hidden="true" /> 刪除</button>
          </div>
        </li>)}
      </ul>}
  </section>;
}
