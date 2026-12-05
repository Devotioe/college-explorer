import { useEffect, useState } from "react";
import type { CourseListItem, CoursePage } from "../lib/course-list-item";

export type DiscoveryRequest = {
  query: string;
  school: "ALL" | CourseListItem["school"];
  level: "ALL" | "大學部" | "研究所";
  language: "ALL" | "中文" | "英文";
  page: number;
  pageSize: 12 | 24 | 48;
  delay: number;
};

async function getCoursePage(params: URLSearchParams, signal: AbortSignal): Promise<CoursePage> {
  const response = await fetch(`/api/courses?${params}`, { signal });
  if (!response.ok) throw new Error("無法讀取課程");
  return response.json();
}

export function useCourseCatalogBootstrap() {
  const [state, setState] = useState<{ ready: boolean; error?: string }>({ ready: false });

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    async function initialize() {
      const status = await fetch("/api/courses/bootstrap", { signal });
      if (!status.ok) throw new Error("無法讀取課程匯入狀態");
      let { imported: cursor, done } = await status.json() as { imported: number; done: boolean };
      while (!done) {
        const response = await fetch("/api/courses/bootstrap", {
          method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ cursor }), signal,
        });
        if (!response.ok) throw new Error("課程匯入失敗");
        const next = await response.json() as { cursor: number; done: boolean };
        if (!next.done && next.cursor <= cursor) throw new Error("課程匯入未完成");
        ({ cursor, done } = next);
      }
      if (!signal.aborted) setState({ ready: true });
    }
    void initialize().catch((error: unknown) => {
      if (!signal.aborted) setState({ ready: false, error: error instanceof Error ? error.message : "課程載入失敗" });
    });
    return () => controller.abort();
  }, []);

  return state;
}

export function useFullCourseCatalog(enabled: boolean) {
  const [catalog, setCatalog] = useState<{ courses?: CourseListItem[]; error?: string }>();
  const loaded = Boolean(catalog?.courses);

  useEffect(() => {
    if (!enabled || loaded) return;
    const controller = new AbortController();
    const { signal } = controller;
    const loadPage = (page: number) => getCoursePage(new URLSearchParams({ page: String(page), pageSize: "500" }), signal);
    async function loadCatalog() {
      const first = await loadPage(1);
      const courses = first.courses;
      for (let page = 2; page <= first.pagination.pages; page += 1) {
        courses.push(...(await loadPage(page)).courses);
      }
      if (!signal.aborted) setCatalog({ courses });
    }
    void loadCatalog().catch(() => {
      if (!signal.aborted) setCatalog({ error: "無法載入完整課程目錄" });
    });
    return () => controller.abort();
  }, [enabled, loaded]);

  return catalog;
}

export function useCourseDiscovery(enabled: boolean, request: DiscoveryRequest) {
  const [result, setResult] = useState<{ request: DiscoveryRequest; data?: CoursePage; fallback?: boolean; error?: string }>();

  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    const { signal } = controller;
    const { page, pageSize } = request;
    const filters = {
      school: request.school === "ALL" ? "" : request.school,
      level: request.level === "ALL" ? "" : request.level,
      language: request.language === "ALL" ? "" : request.language,
    };
    const query = request.query.trim();
    const params = new URLSearchParams({ page: String(page), pageSize: String(pageSize), ...filters });
    async function load() {
      let fallback = false;
      if (query) {
        try {
          const response = await fetch("/api/semantic-search", {
            method: "POST", headers: { "content-type": "application/json" },
            body: JSON.stringify({ query, page, pageSize, ...filters }), signal,
          });
          if (!response.ok) throw new Error("語意搜尋失敗");
          const data = await response.json() as CoursePage;
          if (signal.aborted) return;
          if (data.pagination.total > 0) {
            setResult({ request, data });
            return;
          }
        } catch {
          if (signal.aborted) return;
          fallback = true;
        }
        params.set("q", query);
      }
      const data = await getCoursePage(params, signal);
      if (!signal.aborted) setResult({ request, data, fallback });
    }
    const timer = window.setTimeout(() => {
      void load().catch(() => {
        if (!signal.aborted) setResult({ request, error: "無法載入課程，請重試。" });
      });
    }, request.delay);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [enabled, request]);

  return result?.request === request ? result : undefined;
}
