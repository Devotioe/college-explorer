import type { Metadata } from "next";
import { ProfileView } from "../../components/profile-view";
import { getCurrentPasswordUser } from "../../lib/password-auth";
import { readTranscriptLibrary } from "../../lib/transcript-library";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "我的檔案｜Course Compass" };

// Account, transcripts, mascot and course records all live here; the avatar menu links to each
// section with a hash (#account, #transcripts, #mascot, #records).
export default async function ProfilePage() {
  const user = await getCurrentPasswordUser().catch(() => null);
  const library = user ? await readTranscriptLibrary(user.id).catch(() => null) : null;
  return <ProfileView
    initialUser={user ? { id: user.id, email: user.email, displayName: user.displayName, homeSchool: user.homeSchool } : null}
    initialLibrary={library ? JSON.parse(JSON.stringify(library)) : null} />;
}
