import { BookOpen, Check, Compass } from "lucide-react";
import { nccuRequirementTableUrl } from "../lib/curricula";
import { nccuTranscriptCurriculum } from "../lib/nccu-course-match";
import { mascotIconPath, type NccuStudyProfile } from "../lib/nccu-study-profile";
import { profileMascots } from "../lib/nccu-study-profile";

const assignmentLabels = {
  "home-department": "本科系同名配對",
  curriculum: "依入學年度必修表對照",
  "most-sections": "依歷年開課班次推定",
};

// The full transcript analysis (mascot result, department breakdown, subjects), shared by
// /transcripts/[id] and the 我的修課紀錄 tab of /profile. Mascots come from the course records only;
// when departments tie for the most courses, all of their mascots are shown side by side.
export function TranscriptResult({ profile, fileName, homeDepartment, admissionYear, status }: {
  profile: NccuStudyProfile; fileName?: string; homeDepartment: string; admissionYear: string; status?: boolean;
}) {
  const requirementSource = nccuTranscriptCurriculum(homeDepartment, admissionYear)?.source ?? nccuRequirementTableUrl(admissionYear);
  const { departments, courseAssignments } = profile;
  const mascots = profileMascots(profile);
  const single = mascots.length === 1 ? mascots[0] : null;
  const tied = mascots.length > 1;
  const mappedCount = courseAssignments.filter(({ department, college, officialUnit }) => department || college || officialUnit).length;

  return <>
    <section className="transcript-result-hero" aria-labelledby="transcript-result-title">
      <div className="transcript-result-art">
        {single
          ? <img src={mascotIconPath(single.symbol, "mascot-results")} alt={single.label} width={512} height={512} />
          : tied ? <ul className="transcript-result-tied" data-mascot-count={mascots.length}>
              {mascots.map((character) => <li key={character.name}>
                <img src={mascotIconPath(character.symbol, "mascot-results")} alt={character.label} width={512} height={512} />
                <span className="text-sm font-semibold">{character.label}</span>
                <small>{character.name}・{character.count} 門</small>
              </li>)}
            </ul>
            : <Compass size={82} strokeWidth={1.3} aria-hidden="true" />}
      </div>
      <div className="transcript-result-heading">
        {status && <p className="flex items-center gap-1.5 text-sm font-semibold"><Check size={17} />成績單已確認</p>}
        {fileName && <div className="transcript-source-badge mt-2"><span>本頁分析</span><strong title={fileName}>{fileName}</strong></div>}
        {homeDepartment && <p className="text-sm">本科系 {homeDepartment}{admissionYear && "・" + admissionYear + " 學年度入學"}</p>}
        <h1 id="transcript-result-title">{single?.label ?? (tied ? "跨系修課並列" : "你的修課分布")}</h1>
        <p>{single ? single.name + "修課最多，共 " + single.count + " 門。"
          : tied ? mascots.length + " 個系所各有 " + mascots[0].count + " 門課，並列第一。"
            : departments.length ? departments[0].name + "修課最多，共 " + departments[0].count + " 門。"
              : "這份成績單目前沒有足夠的課程資料判定吉祥物。"}</p>
        <dl className="transcript-result-metrics">
          <div><dt>修過的科目</dt><dd>{profile.countedCount} 門</dd></div>
          <div><dt>已確認開課單位</dt><dd>{mappedCount} 門</dd></div>
          <div><dt>開課單位待確認</dt><dd>{profile.countedCount - mappedCount} 門</dd></div>
        </dl>
      </div>
    </section>

    <div className="transcript-result-details">
      <section aria-labelledby="result-departments">
        <h2 id="result-departments">系所修課分布</h2>
        {departments.length ? <dl className="transcript-result-list">
          {departments.map(({ name, count }) => <div key={name}><dt>{name}</dt><dd>{count} 門</dd></div>)}
        </dl> : <p className="mt-3 text-sm">目前沒有可配對到系所的科目。</p>}
      </section>
      <section aria-labelledby="result-courses">
        <h2 id="result-courses" className="flex items-center gap-2"><BookOpen size={19} />科目與對應系所</h2>
        {homeDepartment && <a className="mb-2 inline-block text-sm underline" href={requirementSource} target="_blank" rel="noreferrer">查閱校方必修科目表</a>}
        {courseAssignments.length ? <div className="overflow-x-auto">
          <table className="transcript-result-grid">
            <thead><tr><th scope="col">科目</th><th scope="col">開課單位</th></tr></thead>
            <tbody>{courseAssignments.map(({ key, courseName, courseCode, department, college, officialUnit, reason }) => <tr key={key}>
              <td>{courseName}{courseCode && <small>{courseCode}</small>}</td>
              <td>{department ?? officialUnit ?? college ?? "待確認"}
                {reason && <small>{assignmentLabels[reason]}</small>}</td>
            </tr>)}</tbody>
          </table>
        </div> : <p className="mt-3 text-sm">這份成績單尚無可計入的修課紀錄。</p>}
      </section>
    </div>
  </>;
}
