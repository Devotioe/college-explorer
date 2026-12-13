// A signed, expiring token that carries the result of stage one between the two steps. The client
// only holds it and sends it back, so it cannot change the skills or questions that reach the
// stage-two prompt. Uses Web Crypto (Workers and Node).

const encoder = new TextEncoder();
const decoder = new TextDecoder();

function toBase64Url(bytes: Uint8Array) {
  let text = "";
  for (const byte of bytes) text += String.fromCharCode(byte);
  return btoa(text).replace(/\+/gu, "-").replace(/\//gu, "_").replace(/=+$/u, "");
}

function fromBase64Url(text: string) {
  const padded = text.replace(/-/gu, "+").replace(/_/gu, "/") + "=".repeat((4 - (text.length % 4)) % 4);
  return Uint8Array.from(atob(padded), (char) => char.charCodeAt(0));
}

function importKey(secret: string, usage: "sign" | "verify") {
  return crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, [usage]);
}

export const TOKEN_TTL_MS = 30 * 60 * 1000;

export async function signToken(payload: object, secret: string, now = Date.now(), ttlMs = TOKEN_TTL_MS) {
  const body = toBase64Url(encoder.encode(JSON.stringify({ ...payload, exp: now + ttlMs })));
  const signature = await crypto.subtle.sign("HMAC", await importKey(secret, "sign"), encoder.encode(body));
  return body + "." + toBase64Url(new Uint8Array(signature));
}

// Returns the payload, or null when the token is malformed, tampered with, or expired.
export async function verifyToken<T extends object>(token: unknown, secret: string, now = Date.now()): Promise<(T & { exp: number }) | null> {
  if (typeof token !== "string" || token.length > 60_000) return null;
  const [body, signature, extra] = token.split(".");
  if (!body || !signature || extra !== undefined) return null;
  try {
    const valid = await crypto.subtle.verify("HMAC", await importKey(secret, "verify"), fromBase64Url(signature), encoder.encode(body));
    if (!valid) return null;
    const payload = JSON.parse(decoder.decode(fromBase64Url(body)));
    return payload && typeof payload === "object" && typeof payload.exp === "number" && payload.exp > now ? payload : null;
  } catch {
    return null;
  }
}
