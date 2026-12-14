import { env } from "cloudflare:workers";
import { NextResponse } from "next/server";
import { createPasswordSession, passwordSessionCookie, RegistrationError, registerPasswordUser } from "../../../../lib/password-auth";
import { enforceRateLimit } from "../../../../lib/request-rate-limit";

export async function POST(request: Request) {
  const body = await request.json().catch(() => null) as { email?: unknown; displayName?: unknown; password?: unknown } | null;
  if (typeof body?.email !== "string" || body.email.length > 254 || typeof body.displayName !== "string" || typeof body.password !== "string") {
    return NextResponse.json({ error: "請輸入有效的 Email、顯示名稱與密碼。" }, { status: 400 });
  }
  const limited = await enforceRateLimit(env.DB, request, "register");
  if (limited) return limited;
  try {
    const user = await registerPasswordUser(body.email, body.displayName, body.password);
    const token = await createPasswordSession(user.id);
    const response = NextResponse.json({ user }, { status: 201 });
    response.cookies.set(passwordSessionCookie(token, request));
    return response;
  } catch (error) {
    if (error instanceof RegistrationError) return NextResponse.json({ error: error.message }, { status: error.status });
    return NextResponse.json({ error: "註冊失敗，請稍後再試。" }, { status: 500 });
  }
}
