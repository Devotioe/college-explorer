import { ArrowLeft } from "lucide-react";
import { notFound } from "next/navigation";
import { getDb } from "../../../db";
import { transcriptUploads } from "../../../db/schema";
import { TranscriptResult } from "../../../components/transcript-result";
import { getCurrentPasswordUser } from "../../../lib/password-auth";
import { analyzeTranscript, ownedTranscript, readTranscriptRows } from "../../../lib/transcript-library";

export const dynamic = "force-dynamic";


export default async function TranscriptResultPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await getCurrentPasswordUser();
  if (!user) return <main className="app-shell min-h-screen p-6">
    <div className="mx-auto max-w-xl rounded-3xl border p-6">
      <h1 className="text-2xl font-bold">登入後查看成績單結果</h1>
      <a className="secondary-action mt-4" href="/">返回 Course Compass</a>
    </div>
  </main>;

  const { id } = await params;
  const db = getDb();
  const [upload] = await db.select({ fileName: transcriptUploads.fileName, fileType: transcriptUploads.fileType, homeDepartment: transcriptUploads.homeDepartment,
    admissionYear: transcriptUploads.admissionYear }).from(transcriptUploads)
    .where(ownedTranscript(user.id, id))
    .limit(1);
  if (!upload || upload.fileType === "sample") notFound();

  const profile = analyzeTranscript(upload, await readTranscriptRows(id));

  return <main className="app-shell min-h-screen px-4 py-6 sm:px-8 sm:py-10">
    <div className="mx-auto max-w-5xl">
      <a className="mb-5 inline-flex items-center gap-2 text-sm font-semibold underline underline-offset-4" href="/?view=map">
        <ArrowLeft size={16} />返回學習路徑
      </a>
      <TranscriptResult profile={profile} fileName={upload.fileName} homeDepartment={upload.homeDepartment ?? ""} admissionYear={upload.admissionYear ?? ""} status />
    </div>
  </main>;
}
