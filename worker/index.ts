import handler from "vinext/server/fetch-handler";
import { runWithConnectorBinding } from "../lib/connector-context";
import type { ConnectorBinding } from "../lib/connector-contract.mjs";

// API 的 JSON 請求不會超過幾百 KB（地圖內容上限 100,000 字）。宣告的大小超過 1 MB 就直接拒絕，
// 不把整個內容讀進記憶體。成績單上傳（/api/ocr/）有自己的 10 MB 上限，不受這裡影響。
const MAX_API_BODY_BYTES = 1024 * 1024;

function oversizedApiBody(request: Request) {
  if (request.method === "GET" || request.method === "HEAD") return false;
  const { pathname } = new URL(request.url);
  if (!pathname.startsWith("/api/") || pathname.startsWith("/api/ocr/")) return false;
  return Number(request.headers.get("content-length") ?? 0) > MAX_API_BODY_BYTES;
}

const worker = {
  fetch(request: Request, env: Cloudflare.Env, ctx: ExecutionContext<{ CONNECTORS?: ConnectorBinding }>) {
    if (oversizedApiBody(request)) {
      return Response.json({ error: "請求內容過大" }, { status: 413 });
    }
    let binding = ctx.props?.CONNECTORS;
    // Local preview emulates the same request-scoped capability. This branch and
    // the auxiliary service binding are absent from production builds.
    if (import.meta.env.DEV && !binding && env.CONNECTORS) {
      const preview = env.CONNECTORS;
      const expiresAt = Date.now() + 60_000;
      binding = {
        async getContext() {
          if (Date.now() >= expiresAt) return { status: "request_context_expired" };
          return preview.getContext?.() ?? { status: "binding_unavailable" };
        },
        async invoke(connectorId, actionName, args) {
          if (Date.now() >= expiresAt) {
            return { status: "request_context_expired", message: "This request has expired. Please try again." };
          }
          return preview.invoke(connectorId, actionName, args);
        },
      };
    }
    return runWithConnectorBinding(binding, () => handler.fetch(request, env, ctx));
  },
};

export default worker;
