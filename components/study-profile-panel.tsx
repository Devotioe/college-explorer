"use client";

import { GraduationCap } from "lucide-react";
import { mascotIconPath, type NccuStudyProfile } from "../lib/nccu-study-profile";

export function StudyProfilePanel({ profile }: { profile: NccuStudyProfile | null }) {
  const mascot = profile?.departmentMascot;
  const titles = profile?.titles.filter((title) => title !== mascot?.label) ?? [];
  const departments = profile?.departments ?? [];

  function counts(entries: { name: string; count: number }[]) {
    return entries.length ? <dl>
      {entries.map(({ name, count }) => <div key={name}><dt>{name}</dt><dd>{count} 門</dd></div>)}
    </dl> : <p>尚無可分類的課程。</p>;
  }
  return <section className="study-profile" aria-labelledby="study-profile-title">
    <header>
      <div>
        <h2 id="study-profile-title">政大修課分布</h2>
        <p>{profile?.countedCount ? `共 ${profile.countedCount} 門課，${profile.unclassifiedCount} 門尚未分類。同一門課只計一次。` : "儲存政大成績單後，就能查看各學院和系所修了幾門課。"}</p>
      </div>
    </header>
    {!!profile?.countedCount && <>
      {mascot ? <section className="study-profile-mascot" aria-labelledby="study-mascot-title">
        <span className="study-profile-mascot-icon"><img src={mascotIconPath(mascot.symbol)} alt="" width={36} height={36} /></span>
        <div>
          <h3 id="study-mascot-title">修課吉祥物</h3>
          <strong>{mascot.label}</strong>
          <p>{mascot.name}修課最多，共 {mascot.count} 門。</p>
          <a className="study-profile-mascot-credit" href="/mascot-icons/NOTICE.txt">圖示來源與授權</a>
        </div>
      </section> : departments.length > 1 && departments[0].count === departments[1].count && <p className="study-profile-mascot-tie">
        {departments.filter(({ count }) => count === departments[0].count).map(({ name }) => name).join("、")}並列最多。吉祥物會在單一系所領先時顯示。
      </p>}
      {titles.length > 0 && <div className="study-profile-titles" aria-label="修課稱號">
        {titles.map((title) => <span key={title}><GraduationCap size={16} />{title}</span>)}
      </div>}
      <div className="study-profile-counts">
        <section><h3>依學院</h3>{counts(profile.colleges)}</section>
        <section><h3>依系所</h3>{counts(profile.departments)}</section>
      </div>
    </>}
  </section>;
}
