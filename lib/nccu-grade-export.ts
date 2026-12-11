type NccuGradeRow = {
  id: string;
  term: string;
  courseCode: string;
  courseName: string;
  credits: number | null;
  gradeRaw: string;
  confidence: number;
};

function jsonObject(value: unknown): Record<string, unknown> | undefined {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown> : undefined;
}

function exportValue(value: unknown) {
  if (typeof value === "string") return value.trim();
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  return undefined;
}

function normalizeExportYear(value: unknown) {
  const year = exportValue(value)?.normalize("NFKC");
  return year && /^\d{2,3}$/u.test(year) && Number(year) > 0 ? String(Number(year)) : "";
}

export function parseNccuGradeExport(text: string): NccuGradeRow[] {
  let data: unknown;
  try {
    data = JSON.parse(text.replace(/^\uFEFF/u, ""));
  } catch {
    throw new Error("無法讀取 JSON。請選擇政大匯出的原始檔案。");
  }

  const student = Array.isArray(data) && data.length === 1 ? jsonObject(data[0]) : undefined;
  const groups = jsonObject(student?.["課業學習"])?.gradeRecordList;
  if (!Array.isArray(groups)) throw new Error("找不到政大匯出的學期成績資料。請選擇 exportStudentData.json。");

  const rows: NccuGradeRow[] = [];
  for (const [groupIndex, entry] of groups.entries()) {
    const group = jsonObject(entry);
    const groupYear = normalizeExportYear(group?.AcademicYear);
    const records = group?.GradeRecords;
    if (!groupYear || !Array.isArray(records)) throw new Error(`第 ${groupIndex + 1} 組學年度資料格式有誤。`);
    if (rows.length + records.length > 300) throw new Error("一份成績單最多可匯入 300 筆學期成績。");

    for (const entry of records) {
      const record = jsonObject(entry);
      const year = normalizeExportYear(record?.academicYear);
      const semester = exportValue(record?.semester)?.normalize("NFKC");
      const courseName = typeof record?.courseName === "string" ? record.courseName.trim() : "";
      const courseCode = exportValue(record?.courseCode);
      const credit = exportValue(record?.credit)?.normalize("NFKC");
      const credits = credit ? Number(credit) : null;
      const score = record?.score === null ? "" : exportValue(record?.score);
      const numericScore = score?.normalize("NFKC");
      if (year !== groupYear || !semester || !/^[123]$/u.test(semester) || !courseName || courseName.length > 160
        || !courseCode || courseCode.length > 40 || credit === undefined
        || (credits !== null && (!/^\d+(?:\.\d+)?$/u.test(credit) || credits < 0 || credits > 20 || credits % .5 !== 0))
        || score === undefined || score.length > 20 || (numericScore && /^[-+]?\d+(?:\.\d+)?$/u.test(numericScore)
          && (Number(numericScore) < 0 || Number(numericScore) > 100))) {
        throw new Error(`第 ${rows.length + 1} 筆課程的學期、課號、課名、學分或成績格式有誤。請重新匯出檔案。`);
      }
      const gradeRaw = !score || /^[\s\p{Pd}−]+$/u.test(score) ? "未登錄" : score;
      rows.push({ id: `json-${rows.length + 1}`, term: `${year}-${semester}`, courseCode, courseName, credits, gradeRaw, confidence: 1 });
    }
  }
  if (!rows.length) throw new Error("這份政大 JSON 沒有可以匯入的課程紀錄。");
  return rows;
}
