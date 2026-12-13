import { NextResponse } from "next/server";
import { parseSettingsBody } from "../../../../lib/home-school";
import { getCurrentPasswordUser, setHomeSchool } from "../../../../lib/password-auth";

// Account settings. For now only the home school (本校); guests keep it in localStorage instead.
export async function PATCH(request: Request) {
  const user = await getCurrentPasswordUser().catch(() => null);
  if (!user) return NextResponse.json({ error: "請先登入。" }, { status: 401 });
  const parsed = parseSettingsBody(await request.json().catch(() => null));
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });
  await setHomeSchool(user.id, parsed.homeSchool);
  return NextResponse.json({ user: { ...user, homeSchool: parsed.homeSchool } });
}
