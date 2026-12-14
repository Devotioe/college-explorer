import { env } from "cloudflare:workers";
import { NextResponse } from "next/server";
import { authenticatePasswordUser, createPasswordSession, normalizeEmail, passwordSessionCookie } from "../../../../lib/password-auth";
import { enforceRateLimit } from "../../../../lib/request-rate-limit";

export async function POST(request: Request) {
  const body = await request.json().catch(() => null) as { email?: unknown; password?: unknown } | null;
  if (typeof body?.email !== "string" || body.email.length > 254 || typeof body.password !== "string") {
    return NextResponse.json({ error: "請輸入有效的 Email 與密碼。" }, { status: 400 });
  }
  const email = normalizeEmail(body.email);
  const limited = await enforceRateLimit(env.DB, request, "login", email);
  if (limited) return limited;
  try {
    const user = await authenticatePasswordUser(email, body.password);
    if (!user) return NextResponse.json({ error: "Email 或密碼不正確" }, { status: 401 });
    const token = await createPasswordSession(user.id);
    const response = NextResponse.json({ user });
    response.cookies.set(passwordSessionCookie(token, request));
    return response;
  } catch {
    return NextResponse.json({ error: "登入失敗，請稍後再試" }, { status: 500 });
  }
}
