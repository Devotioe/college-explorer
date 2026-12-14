const MAX_JSON_BYTES = 1024 * 1024;
const MAX_OCR_BYTES = 12 * 1024 * 1024;

export async function protectApiRequest(request: Request, pathname: string): Promise<Request | Response> {
  if (request.method === "GET" || request.method === "HEAD" || request.method === "OPTIONS") return request;

  const origin = request.headers.get("origin");
  if ((origin && origin !== new URL(request.url).origin) || request.headers.get("sec-fetch-site") === "cross-site") {
    return Response.json({ error: "請從本站送出請求。" }, { status: 403 });
  }

  const maxBytes = pathname === "/api/ocr/transcript" ? MAX_OCR_BYTES : MAX_JSON_BYTES;
  if (Number(request.headers.get("content-length")) > maxBytes) return oversizedRequest();
  // OCR can check the caller and reserve quota before reading the larger upload.
  if (maxBytes === MAX_OCR_BYTES) return request;
  return readBoundedRequest(request, maxBytes);
}

export function protectOcrUpload(request: Request) {
  return readBoundedRequest(request, MAX_OCR_BYTES);
}

function oversizedRequest() {
  return Response.json({ error: "請求內容過大" }, { status: 413 });
}

async function readBoundedRequest(request: Request, maxBytes: number): Promise<Request | Response> {
  if (Number(request.headers.get("content-length")) > maxBytes) return oversizedRequest();
  if (!request.body) return request;

  const encoding = request.headers.get("content-encoding");
  if (encoding && encoding.toLowerCase() !== "identity") {
    return Response.json({ error: "不支援壓縮的請求內容。" }, { status: 415 });
  }

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxBytes) {
        void reader.cancel().catch(() => {});
        return oversizedRequest();
      }
      chunks.push(value);
    }
  } catch {
    return Response.json({ error: "無法讀取請求內容。" }, { status: 400 });
  } finally {
    reader.releaseLock();
  }
  const body = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    body.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new Request(request, { body });
}

export function privateApiResponse(response: Response) {
  const headers = new Headers(response.headers);
  headers.set("Cache-Control", "private, no-store");
  headers.set("X-Content-Type-Options", "nosniff");
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}
