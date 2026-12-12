"use client";

import {
  ArrowRight,
  BookOpen,
  CalendarDays,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock3,
  Compass,
  GraduationCap,
  Heart,
  History,
  AlertTriangle,
  ExternalLink,
  Languages,
  LoaderCircle,
  LogIn,
  LogOut,
  Map as MapIcon,
  Network,
  Search,
  Save,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Sun,
  Moon,
  Trash2,
  Pencil,
  University,
  UploadCloud,
  UserRound,
  X,
} from "lucide-react";
import { Fragment, useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { AiLearningPath } from "../components/ai-learning-path";
import { CourseComparison, type ComparisonSlots } from "../components/course-comparison";
import { CoursePlan, CoursePlanPicker } from "../components/course-plan";
import { CourseSemesterPlan, DepartmentCoursePlan } from "../components/course-roadmap";
import { TranscriptDialog } from "../components/transcript-dialog";
import { useCourseCatalogBootstrap, useCourseDiscovery, useFullCourseCatalog, type DiscoveryRequest } from "../hooks/use-course-catalog";
import type { CourseListItem } from "../lib/course-list-item";
import { buildCourseMapBranches, buildCourseMapContinuations, getCourseRequirementNotes, type CourseMapBranch, type CourseMapContinuation } from "../lib/course-map";
import { rankComparisonCourses } from "../lib/course-comparison";
import { describeMeetings, parsePlanMeetings, planSectionFromOffering, readPlanEntries, type PlanEntry } from "../lib/course-plan";
import { courseSearchSubject } from "../lib/course-search-query.mjs";
import { normalizeNccuCourseCode } from "../lib/nccu-course-code.mjs";
import type { NccuOffering } from "../lib/nccu-offerings";
import { mascotIconPath, normalizeNccuDepartment, type NccuStudyProfile } from "../lib/nccu-study-profile";
import { filterTeacherReviewsByYear, getReviewAcademicYears, unknownReviewAcademicYear } from "../lib/review-academic-years";
import type { ReviewDetails, TeacherReviewGroup } from "../lib/student-reviews";
import { initialTheme, readStoredTheme, type Theme } from "../lib/theme";
import type { TranscriptLibrary } from "../lib/transcript-review";

type School = "NTHU" | "NCCU";
type Account = { id: string; email: string; displayName: string };
type Course = {
  id: string;
  school: School;
  code: string;
  title: string;
  titleEn: string;
  unit: string;
  credits: number;
  level: "大學部" | "研究所";
  language: "中文" | "英文";
  time: string;
  teacher: string;
  tags: string[];
  summary: string;
  prerequisites?: string;
  continuationSuggestions?: string[][];
  semester?: string;
  latestOfferingTerm?: string;
  fit: number;
  reasons: { label: string; value: number; note: string }[];
  source: "附件資料" | "清大官方開放課程資料" | "政大課程資料" | "原型語意示範";
};

const featuredMapCourses: Course[] = [
  {
    id: "nthu-cs1001", school: "NTHU", code: "CS 1001", title: "程式設計一",
    titleEn: "Introduction to Programming I", unit: "資訊工程學系", credits: 3,
    level: "大學部", language: "中文", time: "二 09:00–12:00", teacher: "原型示範教師",
    tags: ["程式設計", "運算思維", "軟體開發"],
    summary: "從運算思維、變數、流程控制到函式，建立開發 App 與軟體產品所需的第一層程式基礎。",
    fit: 92,
    reasons: [
      { label: "語意意圖", value: 98, note: "APP 通常需要程式設計與軟體開發基礎" },
      { label: "能力起點", value: 95, note: "適合作為應用開發學習路徑的第一門課" },
      { label: "實作導向", value: 90, note: "可銜接資料結構、網頁與行動應用課程" },
      { label: "時間適配", value: 84, note: "週二上午目前沒有收藏課衝堂" },
    ], source: "原型語意示範",
  },
  {
    id: "nthu-aes4701", school: "NTHU", code: "AES 4701", title: "環境科學與工程",
    titleEn: "Environmental Science and Engineering", unit: "分析與環境科學研究所", credits: 3,
    level: "大學部", language: "中文", time: "四 15:30–18:20", teacher: "吳劍侯",
    tags: ["永續", "環境治理", "工程"],
    summary: "從環境系統、污染控制與工程方法理解永續議題，適合想把科學分析連到政策實作的學生。",
    fit: 94,
    reasons: [
      { label: "興趣相符", value: 96, note: "符合你設定的永續與公共議題偏好" },
      { label: "能力銜接", value: 90, note: "延伸已修習的普通化學與資料分析" },
      { label: "時間適配", value: 98, note: "不與目前收藏課表衝堂" },
      { label: "跨域價值", value: 92, note: "可連結環境政策與工程兩個領域" },
    ], source: "附件資料",
  },
  {
    id: "nccu-zu1850001", school: "NCCU", code: "ZU1850001", title: "量化的環境治理：永續指標的實作與政治",
    titleEn: "Governing Environment by Numbers", unit: "創新國際學院", credits: 3,
    level: "大學部", language: "英文", time: "時間請見政大課程大綱", teacher: "江順楠",
    tags: ["環境與永續", "政策、法律與治理"],
    summary: "從永續報告、碳盤查與指標政治理解環境治理，並以高等教育永續報告進行實作分析。",
    fit: 91,
    reasons: [
      { label: "興趣相符", value: 95, note: "與永續及社會影響偏好高度吻合" },
      { label: "能力銜接", value: 86, note: "適合已有社會科學基礎的學生" },
      { label: "時間適配", value: 90, note: "週二下午仍有可用時段" },
      { label: "跨校新穎性", value: 94, note: "補足清大工程課較少涵蓋的政策觀點" },
    ], source: "政大課程資料",
  },
  {
    id: "nthu-chem1000", school: "NTHU", code: "CHEM 1000", title: "普通化學乙",
    titleEn: "General Chemistry (B)", unit: "化學系", credits: 3, level: "大學部", language: "中文",
    time: "一 10:10–12:00・三 08:00–09:50", teacher: "黃暄益", tags: ["化學", "基礎科學", "實驗思維"],
    summary: "建立化學反應、物質結構與定量推理基礎，是環境、生醫與材料領域的重要先備能力。",
    fit: 86,
    reasons: [
      { label: "能力補強", value: 93, note: "補足環境科學路徑的化學基礎" },
      { label: "興趣相符", value: 78, note: "與永續主題間接相關" },
      { label: "時間適配", value: 84, note: "週三上午已有一門收藏課接近" },
      { label: "路徑重要性", value: 90, note: "是多門進階課程的概念基礎" },
    ], source: "附件資料",
  },
  {
    id: "nccu-000358011", school: "NCCU", code: "000358011", title: "資料分析與程式設計入門",
    titleEn: "Introduction to Data Analysis and Programming", unit: "資訊管理學系", credits: 3, level: "大學部", language: "中文",
    time: "時間請見政大課程大綱", teacher: "李曉惠等歷年授課教師", tags: ["資料與 AI", "程式與軟體"],
    summary: "政大正式課程資料中的資料分析與程式設計入門課程，實際開課教師與時段請以當期課程大綱為準。",
    fit: 89,
    reasons: [
      { label: "興趣相符", value: 92, note: "同時命中資料與社會影響兩項偏好" },
      { label: "能力銜接", value: 88, note: "可延伸你已收藏的統計入門" },
      { label: "時間適配", value: 85, note: "與週三上午課程無衝突" },
      { label: "跨域價值", value: 93, note: "連結技術實作與治理議題" },
    ], source: "政大課程資料",
  },
  {
    id: "nthu-bmes1111", school: "NTHU", code: "BMES 1111", title: "生醫工程與環境科學導論",
    titleEn: "Introduction to Biomedical Engineering and Environmental Sciences", unit: "生醫工程與環境科學系",
    credits: 2, level: "大學部", language: "中文", time: "一 15:30–18:20", teacher: "陳之碩、黃郁棻",
    tags: ["生醫", "環境", "跨領域"], summary: "以案例導入生醫工程、環境科學與跨領域研究方法，適合探索方向中的學生。",
    fit: 84,
    reasons: [
      { label: "探索價值", value: 94, note: "一次比較生醫與環境兩條方向" },
      { label: "興趣相符", value: 82, note: "符合環境偏好，生醫為新領域" },
      { label: "時間適配", value: 88, note: "週一下午目前沒有衝堂" },
      { label: "難度適配", value: 76, note: "導論課難度低於你的偏好設定" },
    ], source: "附件資料",
  },
  {
    id: "nccu-zu1841001", school: "NCCU", code: "ZU1841001", title: "科技法律與資料治理",
    titleEn: "Technology Law and Data Governance", unit: "創新國際學院", credits: 3, level: "大學部", language: "英文",
    time: "時間請見政大課程大綱", teacher: "彭睿仁", tags: ["政策、法律與治理", "資料與 AI"],
    summary: "討論個資保護、人工智慧治理、平台責任、跨境資料流通與歐盟資料治理制度。",
    fit: 82,
    reasons: [
      { label: "跨域價值", value: 96, note: "補足技術課程之外的法律視角" },
      { label: "興趣相符", value: 84, note: "符合 AI 社會影響偏好" },
      { label: "時間適配", value: 80, note: "週五上午可排入，但通勤緩衝較短" },
      { label: "能力銜接", value: 70, note: "需適應法律案例閱讀" },
    ], source: "政大課程資料",
  },
  {
    id: "nthu-econ101", school: "NTHU", code: "ECON 1010", title: "經濟學原理",
    titleEn: "Principles of Economics", unit: "經濟學系", credits: 3, level: "大學部", language: "英文",
    time: "二 10:10–12:00・四 10:10–11:00", teacher: "示範教師", tags: ["經濟", "決策", "社會科學"],
    summary: "以供需、誘因與市場失靈建立分析框架，可支援政策與永續議題的判斷。",
    fit: 78,
    reasons: [
      { label: "能力補強", value: 88, note: "提供政策分析需要的經濟基礎" },
      { label: "興趣相符", value: 72, note: "與主要興趣屬間接連結" },
      { label: "時間適配", value: 76, note: "週二上午與移動安排較緊" },
      { label: "語言挑戰", value: 74, note: "英文授課符合你接受的難度" },
    ], source: "附件資料",
  },
  {
    id: "nccu-000359011", school: "NCCU", code: "000359011", title: "統計學（一）", titleEn: "Statistics (I)",
    unit: "統計學系", credits: 3, level: "大學部", language: "中文", time: "時間請見政大課程大綱",
    teacher: "吳漢銘等歷年授課教師", tags: ["資料與 AI", "統計", "量化方法"],
    summary: "介紹敘述統計、機率分配、抽樣分配、估計與假設檢定，並搭配 R 軟體進行計算與解讀。",
    fit: 80,
    reasons: [
      { label: "路徑重要性", value: 95, note: "是資料科學方向的重要基礎" },
      { label: "興趣相符", value: 85, note: "符合量化分析偏好" },
      { label: "時間適配", value: 71, note: "週一上午與清大課程移動成本偏高" },
      { label: "跨校新穎性", value: 69, note: "兩校皆有相近基礎課，可優先比較時段" },
    ], source: "政大課程資料",
  },
  {
    id: "nthu-cs1356", school: "NTHU", code: "CS 1356", title: "程式設計二", titleEn: "Introduction to Programming (II)", unit: "資訊工程學系", credits: 3, level: "大學部", language: "中文", time: "二 Ta–Tc", teacher: "陳煥宗", tags: ["程式設計", "軟體開發", "運算思維"], summary: "延伸基礎程式設計，進入物件、模組與較完整的程式實作。", fit: 88, reasons: [{ label: "能力銜接", value: 95, note: "直接延續程式設計一" }, { label: "實作深度", value: 90, note: "增加較完整的程式專題" }, { label: "路徑重要性", value: 92, note: "銜接資料結構與軟體課程" }, { label: "時間適配", value: 76, note: "需確認晚間節次" }], source: "附件資料",
  },
  {
    id: "nthu-cs2351", school: "NTHU", code: "CS 2351", title: "資料結構", titleEn: "Data Structures", unit: "資訊工程學系", credits: 3, level: "大學部", language: "中文", time: "二 10:10–12:00・四 10:10–11:00", teacher: "沈志亞", tags: ["程式設計", "資料結構", "演算法"], summary: "學習串列、樹、圖與雜湊等資料結構，建立演算法與軟體效能基礎。", fit: 90, reasons: [{ label: "能力銜接", value: 94, note: "承接程式設計基礎" }, { label: "路徑重要性", value: 97, note: "是演算法與系統課核心先備" }, { label: "實作深度", value: 91, note: "強調資料結構實作" }, { label: "時間適配", value: 82, note: "需確認週二、週四時段" }], source: "附件資料",
  },
  {
    id: "nthu-cs4602", school: "NTHU", code: "CS 4602", title: "機器學習導論", titleEn: "Introduction to Machine Learning", unit: "資訊工程學系", credits: 3, level: "大學部", language: "中文", time: "二 10:10–12:00・四 10:10–11:00", teacher: "郭博智", tags: ["AI", "資料科學", "程式設計"], summary: "介紹監督式與非監督式學習，連結程式實作、資料分析與模型評估。", fit: 91, reasons: [{ label: "興趣相符", value: 96, note: "符合 AI 與資料科學偏好" }, { label: "能力銜接", value: 88, note: "需要程式與統計基礎" }, { label: "實作價值", value: 93, note: "可建立模型實作能力" }, { label: "時間適配", value: 82, note: "需確認週二、週四時段" }], source: "附件資料",
  },
  {
    id: "nthu-aes4702", school: "NTHU", code: "AES 4702", title: "永續環境治理設計思考", titleEn: "Design Thinking for Sustainable Environmental Governance", unit: "分析與環境科學研究所", credits: 3, level: "大學部", language: "中文", time: "四 13:20–16:10", teacher: "陳俊明、周秀娟", tags: ["永續", "環境治理", "設計思考"], summary: "以設計思考處理永續治理問題，從利害關係人需求走向政策與方案原型。", fit: 93, reasons: [{ label: "興趣相符", value: 96, note: "直接連結永續與環境治理" }, { label: "跨域價值", value: 95, note: "融合政策與設計方法" }, { label: "實作深度", value: 89, note: "重視問題定義與方案原型" }, { label: "時間適配", value: 90, note: "週四下午完整時段" }], source: "附件資料",
  },
  {
    id: "nthu-aes5203", school: "NTHU", code: "AES 5203", title: "環境化學", titleEn: "Environment Chemistry", unit: "分析與環境科學研究所", credits: 3, level: "研究所", language: "中文", time: "一 10:10–12:00・五 10:10–12:00", teacher: "董瑞安", tags: ["環境", "化學", "污染分析"], summary: "從化學反應與分析方法理解污染物在環境中的轉化、傳輸與風險。", fit: 87, reasons: [{ label: "領域相符", value: 95, note: "連結環境科學與化學" }, { label: "能力銜接", value: 90, note: "適合已有普通化學基礎" }, { label: "研究價值", value: 92, note: "可銜接污染分析研究" }, { label: "難度適配", value: 78, note: "研究所課程需評估先備" }], source: "附件資料",
  },
  {
    id: "nthu-econ3040", school: "NTHU", code: "ECON 3040", title: "經濟資料分析與預測", titleEn: "Economic Data Analysis and Predictions", unit: "經濟學系", credits: 3, level: "大學部", language: "中文", time: "一 13:20–15:10", teacher: "游朝恩", tags: ["經濟", "資料科學", "量化方法"], summary: "以經濟資料進行整理、建模與預測，連結經濟判斷與實證分析。", fit: 86, reasons: [{ label: "能力銜接", value: 91, note: "結合經濟與資料分析" }, { label: "實作價值", value: 92, note: "強調資料與預測" }, { label: "跨域價值", value: 88, note: "可銜接政策分析" }, { label: "時間適配", value: 82, note: "週一下午時段" }], source: "附件資料",
  },
  {
    id: "nthu-stat2622", school: "NTHU", code: "STAT 2622", title: "統計資料分析", titleEn: "Statistical Data Analysis", unit: "統計學研究所", credits: 3, level: "大學部", language: "中文", time: "二 13:20–14:10・四 13:20–15:10", teacher: "孫政宇", tags: ["統計", "資料科學", "量化方法"], summary: "從描述統計、推論到模型診斷，建立以真實資料回答問題的完整流程。", fit: 89, reasons: [{ label: "能力銜接", value: 94, note: "延伸統計學基礎" }, { label: "實作價值", value: 93, note: "聚焦真實資料分析" }, { label: "路徑重要性", value: 91, note: "支援資料科學與研究方法" }, { label: "時間適配", value: 84, note: "分散於週二、週四" }], source: "附件資料",
  },
  {
    id: "nthu-lst3501", school: "NTHU", code: "LST 3501", title: "科技與法律", titleEn: "Law and Technology", unit: "科技法律研究所", credits: 2, level: "大學部", language: "中文", time: "四 10:10–12:00", teacher: "林勤富", tags: ["科技法律", "AI", "倫理"], summary: "從法律與制度觀點分析科技創新、資料使用與人工智慧帶來的責任問題。", fit: 85, reasons: [{ label: "跨域價值", value: 96, note: "連結科技與法律" }, { label: "興趣相符", value: 88, note: "符合 AI 社會影響偏好" }, { label: "閱讀挑戰", value: 78, note: "需要案例與法規閱讀" }, { label: "時間適配", value: 88, note: "週四上午時段" }], source: "附件資料",
  },
  {
    id: "nthu-cs5605", school: "NTHU", code: "CS 5605", title: "AI 倫理、法律與社會", titleEn: "AI Ethics, Law and Society", unit: "資訊工程學系", credits: 2, level: "研究所", language: "中文", time: "五 10:10–12:00", teacher: "跨域師資", tags: ["AI", "科技法律", "倫理", "社會影響"], summary: "從工程、法律與社會觀點討論人工智慧的公平、責任、治理與風險。", fit: 90, reasons: [{ label: "興趣相符", value: 96, note: "直接命中 AI 社會影響" }, { label: "跨域價值", value: 97, note: "整合工程、法律與倫理" }, { label: "研究價值", value: 88, note: "適合進階議題探索" }, { label: "難度適配", value: 80, note: "研究所課程需評估背景" }], source: "附件資料",
  },
  {
    id: "nthu-klst6206", school: "NTHU", code: "KLST 6206", title: "APP 設計與教育應用", titleEn: "APP Design and Educational Applications", unit: "學習科學與科技研究所", credits: 3, level: "研究所", language: "中文", time: "五 09:00–12:00", teacher: "唐文華", tags: ["APP", "程式設計", "互動設計"], summary: "以 APP 原型與互動設計回應教育情境需求，適合已有程式基礎的學生。", fit: 90, reasons: [{ label: "語意意圖", value: 99, note: "直接對應 APP 設計需求" }, { label: "能力銜接", value: 88, note: "建議先具備程式設計基礎" }, { label: "實作價值", value: 95, note: "產出可操作的應用原型" }, { label: "難度適配", value: 80, note: "研究所課程需評估背景" }], source: "附件資料",
  },
];

const domainRules: Record<string, string[]> = {
  "程式與軟體": ["程式設計", "軟體開發", "運算思維", "資料結構", "演算法", "APP", "互動設計"],
  "資料與 AI": ["資料科學", "AI", "統計", "量化方法"],
  "環境與永續": ["永續", "環境治理", "環境", "污染分析"],
  "政策、法律與治理": ["公共政策", "治理", "科技法律", "倫理", "社會影響"],
  "經濟與決策": ["經濟", "決策", "量化方法"],
  "化學與生醫": ["化學", "基礎科學", "實驗思維", "生醫", "生物"],
  "設計與創新": ["設計思考", "使用者體驗", "互動設計", "視覺設計"],
};

function courseDomains(course: Course) {
  const direct = course.tags.filter((tag) => Object.hasOwn(domainRules, tag));
  const derived = Object.entries(domainRules).filter(([, keywords]) => keywords.some((keyword) => course.tags.includes(keyword))).map(([domain]) => domain);
  return [...new Set([...direct, ...derived])];
}

function sharedDomains(a: Course, b: Course) {
  const bDomains = new Set(courseDomains(b));
  return courseDomains(a).filter((domain) => bDomains.has(domain));
}

function apiCourseToCourse(item: CourseListItem): Course {
  let tags: string[] = [];
  try { tags = JSON.parse(item.topics); } catch { tags = ["其他領域"]; }
  const preferredTopics = new Set(["資料與 AI", "環境與永續", "政策、法律與治理", "設計與創新"]);
  const hasPreferredTopic = tags.some((tag) => preferredTopics.has(tag));
  const contentScore = hasPreferredTopic ? 92 : 68;
  const pathScore = item.level === "研究所" ? 74 : 86;
  const preferenceScore = hasPreferredTopic ? 90 : 65;
  const constraintScore = item.schedule && !item.schedule.includes("待確認") && !item.schedule.includes("請見") ? 90 : 60;
  const fit = Math.round(contentScore * .4 + pathScore * .25 + preferenceScore * .2 + constraintScore * .15);
  const title = item.titleZh || item.titleEn || item.code;
  return {
    id: item.id,
    school: item.school,
    code: item.code,
    title,
    titleEn: item.titleEn || title,
    unit: item.department,
    credits: Number(item.credits) || 0,
    level: item.level === "研究所" ? "研究所" : "大學部",
    language: item.language?.includes("英") ? "英文" : "中文",
    time: item.schedule || "時間待確認",
    teacher: item.teacher || "教師待確認",
    tags,
    summary: item.englishSummary || item.description?.trim() || `${item.titleEn || title}，${item.department}於 ${item.semester || "歷年"} 學期開設。`,
    prerequisites: item.prerequisites ?? undefined,
    continuationSuggestions: item.continuationSuggestions,
    semester: item.semester ?? undefined,
    latestOfferingTerm: item.latestOfferingTerm,
    fit,
    reasons: [
      { label: "課程內容（40%）", value: contentScore, note: hasPreferredTopic ? `命中目前偏好：${tags.join("、")}` : `目前分類為${tags.join("、")}` },
      { label: "學習路徑（25%）", value: pathScore, note: item.level === "研究所" ? "研究所課程需再確認先備能力" : "大學部課程適合作為下一步探索" },
      { label: "個人偏好（20%）", value: preferenceScore, note: hasPreferredTopic ? "符合目前設定的資料、永續、治理或跨域偏好" : "與目前示範偏好連結較弱" },
      { label: "時段與限制（15%）", value: constraintScore, note: constraintScore === 90 ? "包含可供檢查的開課時段" : "尚需至校方系統確認時段與限制" },
    ],
    source: item.school === "NTHU" ? "清大官方開放課程資料" : "政大課程資料",
  };
}

const schoolLabel: Record<School, string> = { NTHU: "清大", NCCU: "政大" };
const sharedTopicExplanation = "兩門課的課程標籤若能歸到同一個學習領域，就列為共同主題。例如「程式設計」和「資料結構」都歸入「程式與軟體」。";
const favoritesKey = "course-compass-favorites";
const coursePlanKey = "course-compass-plan";
const quickSearchExamples = ["我想學做手機 APP", "零基礎學資料分析", "永續與環境治理"];
const pageSizes = [12, 24, 48] as const;
const courseColumns = [1, 2, 3] as const;
const initialDiscovery: DiscoveryRequest = { query: "", school: "ALL", level: "ALL", language: "ALL", page: 1, pageSize: 24, delay: 0 };

function SchoolBadge({ school }: { school: School }) {
  return <span className={`school-badge ${school === "NTHU" ? "school-nthu" : "school-nccu"}`}>{schoolLabel[school]}</span>;
}

function FavoriteButton({ course, saved, disabled, toggle }: { course: Course; saved: boolean; disabled: boolean; toggle: (id: string) => void }) {
  return <button type="button" aria-label={`${saved ? "取消收藏" : "收藏"} ${course.title}`} aria-pressed={saved} disabled={disabled}
    className={`icon-button ${saved ? "icon-button-saved" : ""}`}
    onClick={(event) => { event.stopPropagation(); toggle(course.id); }}>
    <Heart size={16} fill={saved ? "currentColor" : "none"} />
  </button>;
}

function PlanButton({ course, planned, disabled, open }: { course: Course; planned: boolean; disabled: boolean; open: (course: Course) => void }) {
  const label = `${planned ? "編輯課表" : "規劃課表"} ${course.title}`;
  return <button type="button" aria-label={label} title={label} disabled={disabled}
    className={`icon-button plan-icon${planned ? " icon-button-planned" : ""}`}
    onClick={(event) => { event.stopPropagation(); open(course); }}>
    <CalendarDays size={16} aria-hidden="true" />
  </button>;
}

export default function Home() {
  const [view, setView] = useState<"discover" | "map" | "favorites" | "plan">("discover");
  const [discovery, setDiscovery] = useState(initialDiscovery);
  const { query, school, level, language, pageSize } = discovery;
  const [columns, setColumns] = useState<1 | 2 | 3>(2);
  const [selectedCourse, setSelected] = useState<Course>();
  const [comparison, setComparison] = useState<ComparisonSlots<Course>>([null, null]);
  const [storedFavorites, setStoredFavorites] = useState<string[] | null>(null);
  const [favoriteStorageError, setFavoriteStorageError] = useState(false);
  const saved = storedFavorites ?? [];
  const [planEntries, setPlanEntries] = useState<PlanEntry[] | null>(null);
  const [planStorageError, setPlanStorageError] = useState(false);
  const [planCourse, setPlanCourse] = useState<Course | null>(null);
  const [planTerm, setPlanTerm] = useState<string>();
  const plannedIds = useMemo(() => new Set(planEntries?.map(({ courseId }) => courseId)), [planEntries]);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [theme, setTheme] = useState<Theme>(initialTheme);
  const [account, setAccount] = useState<Account | null>(null);
  const [authPurpose, setAuthPurpose] = useState<"transcript" | "map" | null>(null);
  const [transcriptOpen, setTranscriptOpen] = useState(false);
  const [mapName, setMapName] = useState("我的學習路徑");
  const [courseDetailsOpen, setCourseDetailsOpen] = useState<Course | null>(null);
  const [transcriptState, setTranscriptState] = useState<{ accountId: string; library?: TranscriptLibrary; error?: string }>();
  const accountId = account?.id;
  const currentTranscriptState = transcriptState?.accountId === accountId ? transcriptState : undefined;
  const transcriptLibrary = currentTranscriptState?.library;
  const activeTranscript = transcriptLibrary?.activeTranscript;
  const transcriptCourses = activeTranscript?.rows;
  const bootstrap = useCourseCatalogBootstrap();
  const catalog = useFullCourseCatalog(bootstrap.ready && (
    view === "map" || (view === "favorites" && saved.length > 0) || (view === "plan" && Boolean(planEntries?.length))
  ));
  const discoverResult = useCourseDiscovery(bootstrap.ready && view === "discover", discovery);
  const catalogCourses = useMemo(() => (catalog?.courses ?? []).map(apiCourseToCourse), [catalog?.courses]);
  const courseById = useMemo(() => new Map(catalogCourses.map((course) => [course.id, course])), [catalogCourses]);
  const selected = courseById.get(selectedCourse?.id ?? featuredMapCourses[0].id) ?? selectedCourse ?? catalogCourses[0] ?? featuredMapCourses[0];
  const validComparison = rankComparisonCourses(selected, comparison.filter((course): course is Course => course !== null));
  const compare: ComparisonSlots<Course> = [comparison[0] && validComparison.includes(comparison[0]) ? comparison[0] : null,
    comparison[1] && validComparison.includes(comparison[1]) ? comparison[1] : null];
  const discoverCourses = useMemo(() => (discoverResult?.data?.courses ?? []).map(apiCourseToCourse), [discoverResult?.data]);
  const pagination = discoverResult?.data?.pagination;
  const discoverError = bootstrap.error ?? discoverResult?.error;
  const discoverLoading = !discoverError && !discoverResult;
  const catalogStatus = bootstrap.error ?? catalog?.error ?? (catalog?.courses ? "" : "正在載入完整課程目錄…");

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);

  useEffect(() => {
    queueMicrotask(() => {
      setTheme(readStoredTheme(localStorage));
      if (new URLSearchParams(window.location.search).get("view") === "map") setView("map");
    });
  }, []);

  useEffect(() => {
    queueMicrotask(() => {
      try {
        const value: unknown = JSON.parse(localStorage.getItem(favoritesKey) ?? "[]");
        setStoredFavorites(Array.isArray(value) ? [...new Set(value.filter((id): id is string => typeof id === "string"))] : []);
      } catch {
        setStoredFavorites([]);
      }
    });
  }, []);

  useEffect(() => {
    if (!storedFavorites) return;
    try {
      localStorage.setItem(favoritesKey, JSON.stringify(storedFavorites));
    } catch {
      queueMicrotask(() => setFavoriteStorageError(true));
    }
  }, [storedFavorites]);

  useEffect(() => {
    queueMicrotask(() => {
      try { setPlanEntries(readPlanEntries(localStorage.getItem(coursePlanKey))); }
      catch { setPlanEntries([]); setPlanStorageError(true); }
    });
  }, []);

  useEffect(() => {
    if (!planEntries) return;
    try { localStorage.setItem(coursePlanKey, JSON.stringify(planEntries)); }
    catch { queueMicrotask(() => setPlanStorageError(true)); }
  }, [planEntries]);

  useEffect(() => {
    let active = true;
    void fetch("/api/auth/me").then(async (response) => await response.json() as { user: Account | null }).then((data) => { if (active) setAccount(data.user); }).catch(() => { if (active) setAccount(null); });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!accountId) return;
    const controller = new AbortController();
    void fetch("/api/transcripts?summary=1", { signal: controller.signal }).then(async (response) => {
      if (!response.ok) throw new Error();
      const library = await response.json() as TranscriptLibrary;
      if (!controller.signal.aborted) setTranscriptState({ accountId, library });
    }).catch(() => {
      if (!controller.signal.aborted) setTranscriptState({ accountId, error: "目前無法讀取成績單紀錄。" });
    });
    return () => controller.abort();
  }, [accountId]);

  const toggleTheme = () => {
    const nextTheme = theme === "light" ? "dark" : "light";
    setTheme(nextTheme);
    localStorage.setItem("course-compass-theme", nextTheme);
    document.documentElement.dataset.theme = nextTheme;
  };

  const favoriteCourses = saved.flatMap((id) => {
    const course = courseById.get(id);
    return course ? [course] : [];
  });
  const visibleCourses = view === "favorites" ? favoriteCourses : discoverCourses;
  const toggleFavorite = (id: string) => setStoredFavorites((items) => items?.includes(id) ? items.filter((item) => item !== id) : [...(items ?? []), id]);
  const removePlanEntry = (entry: PlanEntry) => setPlanEntries((items) => items?.filter((item) => item.courseId !== entry.courseId || item.term !== entry.term) ?? []);
  const storePlanEntry = (entry: PlanEntry) => {
    setPlanEntries((items) => [...(items ?? []).filter((item) => item.courseId !== entry.courseId || item.term !== entry.term), entry]);
    setPlanTerm(entry.term);
  };
  const savePlanEntry = (entry: PlanEntry) => {
    storePlanEntry(entry);
    setPlanCourse(null);
    setView("plan");
  };
  const updateDiscovery = (changes: Partial<DiscoveryRequest> = {}) => {
    setDiscovery((current) => ({ ...current, page: 1, delay: 0, ...changes }));
  };
  const submitSearch = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    updateDiscovery();
  };
  const changePage = (page: number) => {
    updateDiscovery({ page });
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const mapBranches = useMemo(
    () => view === "map" ? buildCourseMapBranches(selected, catalogCourses, transcriptCourses ?? [], sharedDomains) : [],
    [view, selected, catalogCourses, transcriptCourses],
  );
  const mapContinuations = useMemo(
    () => view === "map" ? buildCourseMapContinuations(selected, catalogCourses, selected.continuationSuggestions) : [],
    [view, selected, catalogCourses],
  );
  const studyProfile = transcriptLibrary?.profile ?? null;
  const departmentMascot = studyProfile?.departmentMascot;
  const openCourse = (course: Course) => {
    setSelected(course);
    setCourseDetailsOpen(course);
  };
  const openTranscriptFlow = () => {
    if (account) setTranscriptOpen(true);
    else setAuthPurpose("transcript");
  };

  const resetFilters = () => updateDiscovery({ school: "ALL", level: "ALL", language: "ALL", query: "" });
  const logout = async () => {
    await fetch("/api/auth/logout", { method: "POST" });
    setAccount(null);
    setTranscriptState(undefined);
    setMapName("我的學習路徑");
    setTranscriptOpen(false);
  };

  return (
    <main className="app-shell min-h-screen">
      <header className="site-header sticky top-0 z-40 border-b backdrop-blur-xl">
        <div className="mx-auto flex max-w-[1500px] items-center gap-4 px-4 py-3 sm:px-6 lg:px-8">
          <button className="flex items-center gap-3" onClick={() => setView("discover")}>
            <span className="brand-mark grid h-10 w-10 place-items-center rounded-2xl text-white shadow-sm"><Network size={19} /></span>
            <span className="text-left text-[15px] font-bold tracking-[0.08em]">Course Compass</span>
          </button>
          <nav className="ml-auto hidden items-center gap-1 rounded-full border border-black/8 bg-white/65 p-1 sm:flex">
            <button className={`nav-pill ${view === "discover" ? "nav-pill-active" : ""}`} onClick={() => setView("discover")}><Compass size={15} /> 探索</button>
            <button className={`nav-pill ${view === "map" ? "nav-pill-active" : ""}`} onClick={() => setView("map")}><MapIcon size={15} /> 學習路徑</button>
            <button className={`nav-pill ${view === "favorites" ? "nav-pill-active" : ""}`} onClick={() => setView("favorites")}><Heart size={15} /> 收藏{saved.length > 0 && ` ${saved.length}`}</button>
            <button className={`nav-pill ${view === "plan" ? "nav-pill-active" : ""}`} onClick={() => setView("plan")}><CalendarDays size={15} /> 課表</button>
          </nav>
          <button aria-label={theme === "light" ? "切換暗夜主題" : "切換亮色主題"} className="theme-toggle" onClick={toggleTheme}>
            {theme === "light" ? <Moon size={17} /> : <Sun size={17} />}<span className="hidden lg:inline">{theme === "light" ? "暗夜" : "亮色"}</span>
          </button>
          {account ? <>
            {view !== "map" && <button className="account-upload-button" aria-label="上傳成績單" onClick={openTranscriptFlow}><UploadCloud size={16} /><span className="hidden lg:inline">上傳成績單</span></button>}
            <div className="account-chip">
              <span className="account-avatar">
                {departmentMascot
                  ? <img src={mascotIconPath(departmentMascot.symbol)} alt={departmentMascot.label} title={departmentMascot.label} width={20} height={20} />
                  : <UserRound size={14} />}
              </span>
              <span className="hidden max-w-28 truncate xl:block">{account.displayName}</span>
              <button aria-label="登出" title="登出" onClick={logout}><LogOut size={14} /></button>
            </div>
          </> : <button className="account-login-button" onClick={() => setAuthPurpose("transcript")}><LogIn size={16} /><span>登入 / 註冊</span></button>}
        </div>
      </header>

      <div className="mx-auto max-w-[1500px] px-4 pb-24 sm:px-6 lg:px-8">
        {view === "discover" ? <section className="hero-grid relative overflow-hidden rounded-b-[36px] px-5 py-8 text-white sm:px-8 sm:py-10 lg:px-12">
          <div className="relative z-10 max-w-3xl">
            <form onSubmit={submitSearch} className="hero-search flex max-w-3xl items-center gap-2 rounded-2xl p-2 shadow-[0_24px_60px_rgba(0,0,0,.22)]">
              <Search className="ml-2 shrink-0 text-[#6d7773]" size={20} />
              <input aria-label="搜尋課程" className="min-w-0 flex-1 bg-transparent px-1 py-2 text-sm outline-none sm:text-base"
                placeholder="輸入課名、課號、教師或想學的主題" maxLength={200} value={query}
                onChange={(event) => updateDiscovery({ query: event.target.value, delay: event.target.value.trim() ? 250 : 0 })} />
              {query && <button type="button" aria-label="清除搜尋" className="rounded-lg p-1.5 text-muted-foreground"
                onClick={() => updateDiscovery({ query: "" })}><X size={16} /></button>}
              <button type="submit" disabled={!query.trim()} className="semantic-search-button shrink-0 rounded-xl px-4 py-2.5 text-sm font-bold disabled:opacity-55">搜尋</button>
            </form>
            <div className="mt-3 flex flex-wrap gap-2">
              {quickSearchExamples.map((example) => <button key={example} type="button"
                className="rounded-full border border-white/20 bg-white/10 px-3 py-1 text-xs text-white/85 hover:bg-white/20"
                onClick={() => updateDiscovery({ query: example })}>{example}</button>)}
            </div>
          </div>
          <div className="hero-orbit hidden lg:block" aria-hidden="true"><span className="orbit-ring orbit-one" /><span className="orbit-ring orbit-two" /><span className="orbit-dot dot-one" /><span className="orbit-dot dot-two" /><span className="orbit-dot dot-three" /><span className="orbit-center"><Sparkles size={24} /></span></div>
        </section> : null}

        <div className="mt-5 flex sm:hidden"><button className={`mobile-tab ${view === "discover" ? "mobile-tab-active" : ""}`} onClick={() => setView("discover")}><Compass size={16} />探索</button><button className={`mobile-tab ${view === "map" ? "mobile-tab-active" : ""}`} onClick={() => setView("map")}><MapIcon size={16} />學習路徑</button><button className={`mobile-tab ${view === "favorites" ? "mobile-tab-active" : ""}`} onClick={() => setView("favorites")}><Heart size={16} />收藏{saved.length > 0 && ` ${saved.length}`}</button><button className={`mobile-tab ${view === "plan" ? "mobile-tab-active" : ""}`} onClick={() => setView("plan")}><CalendarDays size={16} />課表</button></div>

        {view === "plan" ? <>
          {Boolean(planEntries?.length) && catalogStatus && <p className="mt-4 text-sm text-muted-foreground" role="status">{catalogStatus}</p>}
          <CoursePlan entries={planEntries ?? []} term={planTerm} setTerm={setPlanTerm} explore={() => setView("discover")}
            canEdit={(id) => courseById.has(id)} edit={(id) => setPlanCourse(courseById.get(id) ?? null)} remove={removePlanEntry} storageError={planStorageError} />
        </> : view !== "map" ? (
          <section className={`mt-7 grid gap-6 ${view === "discover" ? "xl:grid-cols-[260px_minmax(0,1fr)]" : ""}`}>
            {view === "discover" && <aside className={`${filtersOpen ? "block" : "hidden"} xl:block`}>
              <div className="sticky top-24 rounded-3xl border border-black/8 bg-white/80 p-5 shadow-sm">
                <div className="mb-5 flex items-center justify-between"><h2 className="flex items-center gap-2 text-sm font-bold"><SlidersHorizontal size={17} />篩選條件</h2><button className="text-xs font-semibold text-[#d65f43]" onClick={resetFilters}>清除</button></div>
                <FilterGroup label="學校"><FilterButton active={school === "ALL"} onClick={() => updateDiscovery({ school: "ALL" })}>全部</FilterButton><FilterButton active={school === "NTHU"} onClick={() => updateDiscovery({ school: "NTHU" })}>清大</FilterButton><FilterButton active={school === "NCCU"} onClick={() => updateDiscovery({ school: "NCCU" })}>政大</FilterButton></FilterGroup>
                <FilterGroup label="課程層級"><FilterButton active={level === "ALL"} onClick={() => updateDiscovery({ level: "ALL" })}>全部</FilterButton><FilterButton active={level === "大學部"} onClick={() => updateDiscovery({ level: "大學部" })}>大學部</FilterButton><FilterButton active={level === "研究所"} onClick={() => updateDiscovery({ level: "研究所" })}>研究所</FilterButton></FilterGroup>
                <FilterGroup label="授課語言"><FilterButton active={language === "ALL"} onClick={() => updateDiscovery({ language: "ALL" })}>全部</FilterButton><FilterButton active={language === "中文"} onClick={() => updateDiscovery({ language: "中文" })}>中文</FilterButton><FilterButton active={language === "英文"} onClick={() => updateDiscovery({ language: "英文" })}>英文</FilterButton></FilterGroup>
              </div>
            </aside>}

            <div>
              <div className="mb-4 flex items-end justify-between gap-3">
                <h1 className="text-2xl font-bold tracking-tight">{view === "favorites" ? "我的收藏" : query.trim() ? "搜尋結果" : "探索課程"}</h1>
                {view === "discover" && <button className="flex items-center gap-2 rounded-xl border border-black/10 bg-white px-3 py-2 text-xs font-bold xl:hidden" onClick={() => setFiltersOpen((open) => !open)}><SlidersHorizontal size={15} /> 篩選</button>}
              </div>
              {view === "discover" ? <>
                <div className="mb-4 flex flex-wrap items-center gap-2">
                  <span className="filter-summary"><University size={13} />{school === "ALL" ? "兩校" : schoolLabel[school]}</span>
                  <span className="filter-summary"><GraduationCap size={13} />{level === "ALL" ? "所有層級" : level}</span>
                  <span className="filter-summary"><Languages size={13} />{language === "ALL" ? "所有語言" : language}</span>
                  <div className="ml-auto flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
                    <span role="status">{discoverLoading ? query.trim() ? "搜尋中…" : "正在載入課程…" : pagination && `符合 ${pagination.total.toLocaleString("zh-TW")} 門`}</span>
                    <label className="flex items-center gap-1.5">每頁
                      <select aria-label="每頁課程數" className="rounded-lg border bg-background px-1.5 py-1" value={pageSize}
                        onChange={(event) => updateDiscovery({ pageSize: Number(event.target.value) as DiscoveryRequest["pageSize"] })}>
                        {pageSizes.map((size) => <option key={size} value={size}>{size} 門</option>)}
                      </select>
                    </label>
                    <div className="hidden items-center gap-0.5 rounded-lg border bg-background p-0.5 lg:flex" role="group" aria-label="每列顯示欄數">
                      {courseColumns.map((count) => <button key={count} type="button" aria-pressed={columns === count}
                        className={`rounded-md px-2 py-1 ${columns === count ? "bg-foreground text-background" : "hover:text-foreground"}`}
                        onClick={() => setColumns(count)}>{count} 欄</button>)}
                    </div>
                  </div>
                </div>
                {discoverError && <p className="semantic-hint mb-4 rounded-2xl border px-4 py-3 text-sm" role="alert">
                  {discoverError} {bootstrap.ready && <button type="button" className="underline" onClick={() => updateDiscovery({ page: discovery.page })}>重試</button>}
                </p>}
                {discoverResult?.fallback && <p className="semantic-hint mb-4 rounded-2xl border px-4 py-3 text-sm" role="status">語意搜尋暫時無法使用，目前顯示文字搜尋結果。</p>}
              </> : <p className="mb-4 text-sm text-[#6d7773]">{saved.length} 門課程・收藏儲存在此瀏覽器。</p>}
              {favoriteStorageError && <p className="semantic-hint mb-4 rounded-2xl border px-4 py-3 text-sm" role="status">此瀏覽器目前無法儲存收藏。</p>}
              <div className={`grid gap-4 ${view === "favorites" || columns === 2 ? "lg:grid-cols-2" : columns === 3 ? "lg:grid-cols-2 xl:grid-cols-3" : "grid-cols-1"}`}>
                {visibleCourses.map((course) => (
                  <article key={course.id} className={`course-card group ${selected.id === course.id ? "course-card-selected" : ""}`} onClick={() => openCourse(course)}>
                    <div className="flex items-start justify-between gap-3"><div className="flex items-center gap-2"><SchoolBadge school={course.school} /><span className="text-[11px] font-bold tracking-wide text-[#7d8783]">{course.code}</span></div><div className="flex shrink-0 gap-1.5"><FavoriteButton course={course} saved={saved.includes(course.id)} disabled={!storedFavorites} toggle={toggleFavorite} /><PlanButton course={course} planned={plannedIds.has(course.id)} disabled={!planEntries} open={setPlanCourse} /></div></div>
                    <h3 className="mt-4 text-lg font-bold tracking-tight"><button type="button" className="block w-full text-left" onClick={(event) => { event.stopPropagation(); openCourse(course); }}>{course.title}</button></h3><p className="mt-1 line-clamp-1 text-xs text-[#77817d]">{course.titleEn}</p><p className="mt-3 line-clamp-2 text-sm leading-6 text-[#53605c]">{course.summary}</p>
                    <div className="mt-4 flex flex-wrap gap-1.5">{course.tags.map((tag) => <span key={tag} className="tag">{tag}</span>)}</div>
                    <div className="mt-5 space-y-1 border-t border-black/7 pt-4 text-[11px] text-[#6d6872]"><p className="flex items-center gap-1.5"><Clock3 size={12} />{course.latestOfferingTerm ? `${course.latestOfferingTerm} 開課・查看分班時間` : course.time}</p><p className="flex items-center gap-1.5"><BookOpen size={12} />{course.credits} 學分・{course.unit}</p></div>
                  </article>
                ))}
              </div>
              {view === "discover" && pagination && pagination.pages > 1 &&
                <CoursePagination page={pagination.page} totalPages={pagination.pages} onChange={changePage} />}
              {view === "discover" && pagination?.total === 0 && <div className="rounded-3xl border border-dashed border-black/15 bg-white/50 px-6 py-16 text-center"><Search className="mx-auto text-[#9aa29f]" /><h3 className="mt-3 font-bold">沒有符合條件的課程</h3><p className="mt-1 text-sm text-[#75807c]">試著清除部分篩選條件或換一個關鍵字。</p><button className="mt-4 text-sm font-bold text-[#d65f43]" onClick={resetFilters}>清除全部</button></div>}
              {view === "favorites" && visibleCourses.length === 0 && <div className="rounded-3xl border border-dashed border-black/15 bg-white/50 px-6 py-16 text-center"><Heart className="mx-auto text-[#9aa29f]" /><h2 className="mt-3 font-bold">{!storedFavorites ? "正在讀取收藏" : !saved.length ? "還沒有收藏的課程" : catalogStatus || "收藏的課程目前未列在課程目錄中"}</h2><button className="mt-4 text-sm font-bold text-[#d65f43]" onClick={() => setView("discover")}>探索課程</button></div>}
            </div>
          </section>
        ) : <>
          {catalogStatus && <p className="mt-4 text-sm text-muted-foreground" role="status">{catalogStatus}</p>}
          <LearningPathHero selected={selected} branches={mapBranches} continuations={mapContinuations} setSelected={setSelected}
            openDetails={setCourseDetailsOpen} chooseTarget={() => setView("discover")} openTranscript={openTranscriptFlow}
            activeFileName={activeTranscript?.fileName} signedIn={Boolean(account)} catalog={catalogCourses} compare={compare}
            changeComparison={(slot, course) => setComparison((current) => slot === 0 ? [course, current[1]] : [current[0], course])} />
          <AiLearningPath key={"ai-path-" + (account?.id ?? "guest")} signedIn={Boolean(account)} hasTranscript={Boolean(activeTranscript)}
            openTranscript={openTranscriptFlow} openCourse={(id) => { const course = courseById.get(id); if (course) setCourseDetailsOpen(course); }} />
          <CourseSemesterPlan target={selected} catalog={catalogCourses} completedRows={transcriptCourses}
            show={mapBranches.some(({ relation }) => relation === "official")} openDetails={setCourseDetailsOpen} />
          <DepartmentCoursePlan key={`department-${account?.id ?? "guest"}`} catalog={catalogCourses} completedRows={transcriptCourses}
            homeDepartment={normalizeNccuDepartment(activeTranscript?.homeDepartment ?? "")}
            admissionYear={activeTranscript?.admissionYear} openDetails={setCourseDetailsOpen} />
          <RecommendationMap key={account?.id ?? "guest"} selected={selected} setSelected={setSelected} compare={compare}
            catalog={catalogCourses} branches={mapBranches} mapName={mapName} setMapName={setMapName}
            openSignIn={() => setAuthPurpose("map")} restoreComparison={setComparison} />
          <StudyProfilePanel profile={studyProfile} />
        </>}
      </div>
      {authPurpose && <AuthDialog purpose={authPurpose} close={() => setAuthPurpose(null)} onAuthenticated={(user) => {
        setAccount(user);
        setAuthPurpose(null);
        if (authPurpose === "transcript") setTranscriptOpen(true);
      }} />}
      {transcriptOpen && account && <TranscriptDialog displayName={account.displayName} close={() => setTranscriptOpen(false)}
        library={transcriptLibrary} libraryError={currentTranscriptState?.error}
        onLibraryChange={(library) => setTranscriptState({ accountId: account.id, library })} />}
      {courseDetailsOpen && <CourseDetailsModal key={courseDetailsOpen.id} course={courseDetailsOpen}
        favorite={<FavoriteButton course={courseDetailsOpen} saved={saved.includes(courseDetailsOpen.id)} disabled={!storedFavorites} toggle={toggleFavorite} />}
        planEntries={planEntries} addToPlan={storePlanEntry}
        openPlanPicker={(course) => { setCourseDetailsOpen(null); setPlanCourse(course); }}
        showPlan={(term) => { setCourseDetailsOpen(null); setPlanTerm(term); setView("plan"); }}
        showMap={() => { setSelected(courseDetailsOpen); setCourseDetailsOpen(null); setView("map"); }}
        requestedCode={view === "discover" ? normalizeNccuCourseCode(courseSearchSubject(query)) : ""} close={() => setCourseDetailsOpen(null)} />}
      {planCourse && <CoursePlanPicker key={planCourse.id} course={planCourse} entries={planEntries ?? []} preferredTerm={planTerm}
        close={() => setPlanCourse(null)} save={savePlanEntry} />}
    </main>
  );
}

function CoursePagination({ page, totalPages, onChange }: { page: number; totalPages: number; onChange: (page: number) => void }) {
  const pages = totalPages <= 7
    ? Array.from({ length: totalPages }, (_, index) => index + 1)
    : [...new Set([1, page - 1, page, page + 1, totalPages].filter((number) => number >= 1 && number <= totalPages))];
  const buttonStyle = "inline-flex items-center justify-center gap-1 rounded-lg border px-3 py-2 text-xs font-semibold disabled:opacity-40";
  return <nav className="mt-6 flex flex-wrap items-center justify-center gap-1.5" aria-label="課程分頁">
    <button type="button" className={`${buttonStyle} bg-background`} disabled={page === 1} onClick={() => onChange(page - 1)}>
      <ChevronLeft size={14} aria-hidden="true" />上一頁
    </button>
    {pages.map((number, index) => <Fragment key={number}>
      {index > 0 && number > pages[index - 1] + 1 && <span className="px-1 text-xs text-muted-foreground" aria-hidden="true">…</span>}
      <button type="button" aria-label={`第 ${number} 頁`} aria-current={number === page ? "page" : undefined}
        className={`${buttonStyle} min-w-9 ${number === page ? "bg-foreground text-background" : "bg-background"}`}
        onClick={() => { if (number !== page) onChange(number); }}>{number}</button>
    </Fragment>)}
    <button type="button" className={`${buttonStyle} bg-background`} disabled={page === totalPages} onClick={() => onChange(page + 1)}>
      下一頁<ChevronRight size={14} aria-hidden="true" />
    </button>
    <span className="ml-1 text-xs text-muted-foreground">第 {page} / {totalPages} 頁</span>
  </nav>;
}

function AuthDialog({ close, onAuthenticated, purpose }: {
  close: () => void; onAuthenticated: (user: Account) => void; purpose: "transcript" | "map";
}) {
  const [mode, setMode] = useState<"login" | "register">("login");
  const [email, setEmail] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [password, setPassword] = useState("");
  const [status, setStatus] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setSubmitting(true); setStatus("");
    try {
      const response = await fetch(`/api/auth/${mode}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email, password, displayName }) });
      const data = await response.json() as { user?: Account; error?: string };
      if (!response.ok || !data.user) throw new Error(data.error ?? "操作失敗");
      onAuthenticated(data.user);
    } catch (error) { setStatus(error instanceof Error ? error.message : "操作失敗"); }
    finally { setSubmitting(false); }
  };
  return <div className="modal-backdrop" onMouseDown={close}><div className="auth-dialog" onMouseDown={(event) => event.stopPropagation()}>
    <button className="modal-close" aria-label="關閉" onClick={close}><X size={17} /></button>
    <div className="auth-brand"><span><ShieldCheck size={22} /></span><div><p>Course Compass</p><h2>{mode === "login" ? "歡迎回來" : "建立你的 Course Compass 帳號"}</h2></div></div>
    <p className="auth-description">{purpose === "map"
      ? "使用 Course Compass 帳號登入後，就能儲存和查看學習路徑。"
      : "登入後才能上傳成績單。原始檔只用於辨識，不會存進資料庫。"}</p>
    <div className="auth-tabs"><button className={mode === "login" ? "active" : ""} onClick={() => setMode("login")}>登入</button><button className={mode === "register" ? "active" : ""} onClick={() => setMode("register")}>註冊</button></div>
    <form className="auth-form" onSubmit={submit}>
      {mode === "register" && <label><span>顯示名稱</span><input value={displayName} onChange={(event) => setDisplayName(event.target.value)} maxLength={40} required placeholder="例如：小政" /></label>}
      <label><span>Email</span><input type="email" value={email} onChange={(event) => setEmail(event.target.value)} required autoComplete="email" placeholder="name@example.com" /></label>
      <label><span>密碼</span><input type="password" value={password} onChange={(event) => setPassword(event.target.value)} minLength={8} maxLength={128} required autoComplete={mode === "login" ? "current-password" : "new-password"} placeholder="至少 8 個字元" /></label>
      {status && <p className="form-error"><AlertTriangle size={14} />{status}</p>}
      <button className="primary-action" disabled={submitting}>{submitting && <LoaderCircle className="animate-spin" size={16} />}{mode === "login" ? "登入並繼續" : "註冊並繼續"}</button>
    </form>
    <p className="privacy-note"><ShieldCheck size={13} />網站只儲存加鹽後的密碼雜湊。</p>
  </div></div>;
}

type CourseApiDetail = {
  description: string;
  objectives: string;
  descriptionPoints: string[];
  objectivePoints: string[];
  descriptionLanguage?: string;
  objectiveLanguage?: string;
  prerequisites: string;
  offeredTerms: string[];
  offerings?: NccuOffering[];
  syllabusSource: string;
  syllabusUrl: string;
  requirement: string;
  teacher?: string;
  language?: string;
  source?: string;
  teacherReviews?: TeacherReviewGroup[];
};

function CourseTextSection({ title, points, original, originalLabel, language }: {
  title: string; points: string[]; original: string; originalLabel: string; language?: string;
}) {
  const showOriginal = original.trim() && (points.length !== 1 || original.trim() !== points[0]);
  return <section>
    <h3>{title}</h3>
    {points.length > 0
      ? <ul className="course-detail-points" lang={language}>{points.map((point) => <li key={point}>{point}</li>)}</ul>
      : <p>目前沒有可整理的{title}。</p>}
    {showOriginal && <details className="course-text-original">
      <summary>{originalLabel}</summary>
      <p dir="auto">{original}</p>
    </details>}
  </section>;
}

const reviewDetailLabels: [keyof ReviewDetails, string][] = [
  ["teaching", "教學方式與內容"],
  ["workload", "作業與課堂負擔"],
  ["assessment", "考試與評分"],
  ["studentAdvice", "修課感受與建議"],
];

function TeacherReviews({ groups }: { groups: TeacherReviewGroup[] }) {
  const [year, setYear] = useState("");
  const [teacher, setTeacher] = useState("");
  const years = getReviewAcademicYears(groups);
  const reviewsForYear = filterTeacherReviewsByYear(groups, year);
  const shown = teacher ? reviewsForYear.filter((group) => group.teacher === teacher) : reviewsForYear;
  return <section className="course-teacher-reviews" aria-labelledby="course-teacher-reviews-title">
    <div className="course-teacher-reviews-heading">
      <div>
        <h3 id="course-teacher-reviews-title">Dcard 教師評價</h3>
        {!groups.length && <p>這門課目前沒有可核對的 Dcard 教師心得。</p>}
      </div>
      {years.length > 0 && <div className="course-teacher-review-filters">
        <label>評價學年
          <select value={year} onChange={(event) => {
            setYear(event.target.value);
            setTeacher("");
          }}>
            <option value="">請選擇學年</option>
            {years.map((option) => <option key={option} value={option}>
              {option === unknownReviewAcademicYear ? "學年未註明" : `${option} 學年`}
            </option>)}
          </select>
        </label>
        {reviewsForYear.length > 1 && <label>教師
          <select value={teacher} onChange={(event) => setTeacher(event.target.value)}>
            <option value="">所有教師</option>
            {reviewsForYear.map((group) => <option key={group.teacher} value={group.teacher}>{group.teacher}</option>)}
          </select>
        </label>}
      </div>}
    </div>
    {shown.map((group) => <div key={group.teacher} className="course-teacher-review-group">
      <div className="course-teacher-review-meta">
        <h4>{group.teacher}</h4>
        <span>{group.posts.length} 篇 Dcard 來源</span>
      </div>
      <ol className="course-teacher-review-list">
        {group.posts.map((post) => <li key={post.sourceUrl}>
          {post.entries.map((review) => <div key={review.id} className="course-teacher-review-entry">
            <div className="course-teacher-review-meta">
              <strong>{review.course}</strong>
              <span>{review.semester ? `${review.semester} 學期` : "學期未註明"}</span>
              {review.teacher.includes("、") && <span>合授教師 {review.teacher}</span>}
            </div>
            {review.details ? <dl className="course-teacher-review-details">
              {reviewDetailLabels.map(([key, label]) => review.details?.[key] && <div key={key}>
                <dt>{label}</dt>
                <dd>{review.details[key]}</dd>
              </div>)}
            </dl> : <p>{review.summary}</p>}
          </div>)}
          <a href={post.sourceUrl} target="_blank" rel="noreferrer">
            <ExternalLink size={14} aria-hidden="true" />
            {post.entries.every((entry) => entry.sourceEvidence === "archived_comment") ? "查看 Dcard 討論串" : "查看 Dcard 原文"}
          </a>
        </li>)}
      </ol>
    </div>)}
    {shown.length > 0 && <p className="course-teacher-review-note">心得是學生的個人經驗，課程安排與評量可能隨學期或教師調整。</p>}
  </section>;
}

function NccuCourseOfferings({ course, rows, requestedCode, planEntries, addToPlan, showPlan }: {
  course: Course; rows: NccuOffering[]; requestedCode: string;
  planEntries: readonly PlanEntry[] | null; addToPlan: (entry: PlanEntry) => void; showPlan: (term: string) => void;
}) {
  const semesters = [...new Set(rows.map(({ semester }) => semester))];
  const [semester, setSemester] = useState(() => rows.find(({ code }) => code === requestedCode)?.semester ?? semesters[0]);
  const visible = rows.filter((row) => row.semester === semester);
  const planned = planEntries?.find(({ courseId, term }) => courseId === course.id && term === semester);
  return <section aria-label="開課班次">
    <h3>開課班次</h3>
    <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
      <label className="flex items-center gap-2 text-xs">
        學期
        <select value={semester} onChange={(event) => setSemester(event.target.value)} className="rounded-lg border bg-background px-2 py-1.5">
          {semesters.map((term) => <option key={term} value={term}>{term}</option>)}
        </select>
      </label>
      {planned && <button type="button" className="course-compare-action" onClick={() => showPlan(planned.term)}><CalendarDays size={15} aria-hidden="true" />查看課表</button>}
    </div>
    <p className="sr-only" role="status">{planned && `${planned.term} 班次 ${planned.code} 已加入課表`}</p>
    <ul className="grid gap-2 sm:grid-cols-2">
      {visible.map((offering) => {
        const section = planSectionFromOffering(offering);
        const time = section ? describeMeetings(parsePlanMeetings(course.school, section.slots)) : "";
        const added = planned?.code === offering.code;
        const action = added ? "已加入課表" : planned ? "改選此班" : "加入課表";
        return <li key={offering.code} className="rounded-xl border bg-background p-3 text-xs" data-planned={added}>
          <p className="font-semibold">{offering.code}{offering.language && <span className="ml-2 font-normal text-muted-foreground">{offering.language}</span>}</p>
          {offering.title && <p className="mt-1 text-muted-foreground">該學期課名 {offering.title}</p>}
          <p className="mt-1 text-muted-foreground">{offering.teacher || "授課教師待確認"}・{time || offering.schedule || "上課時間待確認"}</p>
          <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
            <a className="inline-flex items-center gap-1 underline underline-offset-2" href={offering.sourceUrl} target="_blank" rel="noreferrer"><ExternalLink size={12} aria-hidden="true" />查看班次來源<span className="sr-only"> {offering.semester} {offering.code}</span></a>
            {section && <button type="button" className="course-compare-action" aria-label={`${action} ${offering.code}`} disabled={!planEntries || added}
              onClick={() => addToPlan({ ...section, courseId: course.id, school: course.school, title: course.title })}>
              {added ? <Check size={15} aria-hidden="true" /> : <CalendarDays size={15} aria-hidden="true" />}{action}
            </button>}
          </div>
        </li>;
      })}
    </ul>
  </section>;
}

function CourseDetailsModal({ course, requestedCode, favorite, planEntries, addToPlan, openPlanPicker, showPlan, showMap, close }: {
  course: Course; requestedCode: string; favorite: React.ReactNode; showMap: () => void; close: () => void;
  planEntries: readonly PlanEntry[] | null; addToPlan: (entry: PlanEntry) => void; openPlanPicker: (course: Course) => void; showPlan: (term: string) => void;
}) {
  const [detail, setDetail] = useState<CourseApiDetail | null>(null);
  const [status, setStatus] = useState("正在載入課程資料…");
  useEffect(() => {
    let active = true;
    void fetch(`/api/courses/${encodeURIComponent(course.id)}`).then(async (response) => {
      const data = await response.json() as { course?: CourseApiDetail; error?: string };
      if (!response.ok || !data.course) throw new Error(data.error ?? "讀取課程資料失敗");
      return data.course;
    }).then((data) => { if (active) { setDetail(data); setStatus(""); } }).catch((error) => { if (active) setStatus(error instanceof Error ? error.message : "讀取課程資料失敗"); });
    return () => { active = false; };
  }, [course.id]);
  return <div className="modal-backdrop" onMouseDown={close}><div className="course-info-dialog" onMouseDown={(event) => event.stopPropagation()}>
    <button className="modal-close" aria-label="關閉" onClick={close}><X size={17} /></button>
    <div className="course-info-hero" data-school={course.school}>
      <div className="flex items-center gap-2">
        <SchoolBadge school={course.school} />
        <span className="course-info-code text-xs font-bold">{course.code}</span>
      </div>
      <h2>{course.title}</h2>
      <p className="course-info-en">{course.titleEn}</p>
      <div className="course-info-meta"><span>{course.unit}</span><span>{course.credits} 學分</span><span>{course.level}</span>{!detail?.offerings?.length && <span>{course.language}</span>}</div>
      <div className="mt-3 flex items-center gap-3">{favorite}
        <PlanButton course={course} planned={Boolean(planEntries?.some(({ courseId }) => courseId === course.id))} disabled={!planEntries} open={openPlanPicker} />
        <button className="path-inline-detail" onClick={showMap}><MapIcon size={15} />設為學習地圖目標</button>
      </div>
    </div>
    <div className="course-info-body">
      {status ? <p className="course-info-status">{status}</p> : <>
        {!!detail?.offerings?.length && <NccuCourseOfferings course={course} rows={detail.offerings} requestedCode={requestedCode}
          planEntries={planEntries} addToPlan={addToPlan} showPlan={showPlan} />}
        <CourseTextSection title="課程簡介" points={detail?.descriptionPoints ?? []}
          language={detail?.descriptionLanguage}
          original={detail?.description ?? ""} originalLabel="查看課程簡介原文" />
        <CourseTextSection title="課程目標與學習成效" points={detail?.objectivePoints ?? []}
          language={detail?.objectiveLanguage}
          original={detail?.objectives ?? ""} originalLabel={course.school === "NTHU" ? "查看課程大綱原文" : "查看學習成效原文"} />
        <div className="course-info-grid"><section><h3>{detail?.offerings?.length ? "歷年授課教師" : "授課教師"}</h3><p>{detail?.teacher || course.teacher}</p></section><section><h3>先修與限制</h3><p>{detail?.prerequisites || "無資料，請以校方系統為準"}</p></section><section><h3>曾開課學期</h3><p>{detail?.offeredTerms?.slice(0, 8).join("、") || "尚無資料"}</p></section><section><h3>資料來源</h3><p>{course.school === "NCCU" ? "政大歷年課程資料" : detail?.source || course.source}</p></section></div>
        {course.school === "NCCU" && <TeacherReviews groups={detail?.teacherReviews ?? []} />}
        <a className="official-syllabus-link" href={detail?.syllabusUrl || (course.school === "NCCU" ? "https://qrysub.nccu.edu.tw/" : "https://curricul.site.nthu.edu.tw/p/406-1208-290365,r7880.php?Lang=zh-tw")} target="_blank" rel="noreferrer"><ExternalLink size={16} />{course.school === "NCCU" ? "前往政大官方課程大綱" : "查看清大課程大綱／查詢系統"}</a>
      </>}
    </div>
  </div></div>;
}

function FilterGroup({ label, children }: { label: string; children: React.ReactNode }) { return <div className="mb-5"><p className="mb-2 text-xs font-bold text-[#64706c]">{label}</p><div className="flex flex-wrap gap-2">{children}</div></div>; }
function FilterButton({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) { return <button className={`filter-button ${active ? "filter-button-active" : ""}`} onClick={onClick}>{active && <Check size={11} />}{children}</button>; }

const mapStatusLabel = { passed: "已符合先修", recorded: "有修課紀錄", "no-record": "無成績單紀錄" };

function MapBranchCard({ branch, targetSchool, setSelected, openDetails }: {
  branch: CourseMapBranch<Course>; targetSchool: School; setSelected: (course: Course) => void;
  openDetails: (course: Course) => void;
}) {
  const course = branch.courses.length === 1 ? branch.courses[0] : undefined;
  const school = branch.courses[0]?.school ?? (branch.relation === "official" ? targetSchool : undefined);
  const options = branch.requirement.split(" 或 ");
  const showOptions = options.length > 4;
  const actions = branch.courses.length > 0 && <div className="learning-branch-actions">
    {branch.courses.map((item) => <button key={item.id} onClick={() => setSelected(item)} aria-label={`將${item.title}設為目標`}>
      {course && !showOptions ? "設為目標" : item.title} <ArrowRight size={12} />
    </button>)}
  </div>;
  return <div className="learning-branch">
    <div className="learning-branch-card" data-school={school} data-status={branch.status}>
      <div className="learning-branch-meta">
        <span>{branch.relation === "official" ? "官方先修" : "共同主題"}{school && `・${schoolLabel[school]}`}</span>
        <span>{branch.status === "passed" && <Check size={12} />}{branch.relation === "related" && branch.status === "passed" ? "已修及格" : mapStatusLabel[branch.status]}</span>
      </div>
      {showOptions ? <details>
        <summary className="learning-branch-conditions">查看可選的 {options.length} 門先修課</summary>
        <p className="learning-branch-conditions">{branch.requirement}</p>
        {actions}
      </details> : <>
        {course ? <>
          <button className="learning-branch-title" onClick={() => openDetails(course)}>{course.title}</button>
          {options.length > 1 && <>
            <p className="learning-branch-conditions">課號 {course.code}</p>
            <p className="learning-branch-conditions">校方先修原文為「{branch.requirement}」。</p>
          </>}
        </> : <strong className="learning-branch-title">{branch.requirement}</strong>}
        {actions}
      </>}
      {branch.conditions && <p className="learning-branch-conditions">{branch.conditions}</p>}
      {branch.topics?.length && <p className="learning-branch-conditions">與目標課同屬「{branch.topics.join("、")}」。</p>}
    </div>
  </div>;
}

function LearningContinuations({ continuations, openDetails, setSelected }: {
  continuations: CourseMapContinuation<Course>[]; openDetails: (course: Course) => void; setSelected: (course: Course) => void;
}) {
  return <section className="learning-continuations" aria-labelledby="learning-continuations-title">
    <h2 id="learning-continuations-title" className="learning-column-title">後續可修</h2>
    {continuations.length ? <ul className="learning-continuation-list">
      {continuations.map((item) => <li key={item.course.id} className="learning-branch-card" data-school={item.course.school}>
        <div className="learning-continuation-meta">
          <span>{item.relation === "official" ? "官方先修關聯" : item.match === "sequence" ? "課名序列建議"
            : item.match === "topic" ? "課名與大綱比對" : "大綱延伸建議"}</span>
          <span>{schoolLabel[item.course.school]}・{item.course.unit}</span>
        </div>
        <button className="learning-branch-title" onClick={() => openDetails(item.course)}>{item.course.title}</button>
        <p className="learning-continuation-reason">{item.reason}</p>
        {(item.requirements.length > 0 || item.notes.length > 0) && <details className="learning-continuation-requirements" open={item.relation === "extension"}>
          <summary>查看完整先修條件</summary>
          {item.requirements.length > 1 && <p>各組條件皆須符合。</p>}
          {item.requirements.length > 0 && <ul>{item.requirements.map((requirement, index) => <li key={index}>{requirement}</li>)}</ul>}
          {item.notes.map((note) => <p key={note}>{note}</p>)}
        </details>}
        {item.relation === "extension" && item.course.prerequisites?.trim() === "無先修設定" &&
          <p className="learning-continuation-requirements">課綱未列先修條件。</p>}
        <div className="learning-branch-actions">
          <button onClick={() => setSelected(item.course)} aria-label={`將${item.course.title}設為目標`}>設為目標</button>
        </div>
      </li>)}
    </ul> : <p className="learning-branch-empty">目前找不到有足夠課程資料支持的後續推薦。</p>}
  </section>;
}

function LearningPathHero({ selected, branches, continuations, setSelected, openDetails, chooseTarget, openTranscript, activeFileName, signedIn, catalog, compare, changeComparison }: {
  selected: Course; branches: CourseMapBranch<Course>[]; continuations: CourseMapContinuation<Course>[]; setSelected: (course: Course) => void;
  openDetails: (course: Course) => void; chooseTarget: () => void; openTranscript: () => void; activeFileName?: string; signedIn: boolean;
  catalog: Course[]; compare: ComparisonSlots<Course>; changeComparison: (slot: 0 | 1, course: Course | null) => void;
}) {
  const prerequisites = branches.filter((branch) => branch.relation === "official");
  const continuationIds = new Set(continuations.map(({ course }) => course.id));
  const related = branches.filter((branch) => branch.relation === "related" && !branch.courses.some(({ id }) => continuationIds.has(id)));
  const requirementNotes = getCourseRequirementNotes(selected);
  return <section className="learning-hero rounded-b-[36px] px-5 py-6 sm:px-8 lg:px-10">
    <div className="mb-4 flex flex-wrap items-center gap-2">
      <button type="button" className="primary-action" onClick={openTranscript}>
        <UploadCloud size={17} aria-hidden="true" />{signedIn ? "管理成績單" : "上傳成績單"}
      </button>
      {activeFileName && <div className="transcript-source-badge" role="status"><Check size={14} aria-hidden="true" />
        <span>分析來源</span><strong title={activeFileName}>{activeFileName}</strong>
      </div>}
    </div>
    <div className="learning-hero-heading">
      <div>
        <h1>課程地圖</h1>
        <p>查看目標課的官方先修、後續可修課程與修課狀態。</p>
      </div>
      <button className="map-choose-target" onClick={chooseTarget}><Search size={16} />探索其他目標</button>
    </div>
    <div className="learning-graph">
      <section className="learning-prerequisites" aria-labelledby="learning-prerequisites-title">
        <h2 id="learning-prerequisites-title" className="learning-column-title">官方先修</h2>
        {prerequisites.length ? <div className="learning-branches">
          {prerequisites.map((branch) => <MapBranchCard key={branch.key}
            branch={branch} targetSchool={selected.school} setSelected={setSelected} openDetails={openDetails} />)}
        </div> : <p className="learning-branch-empty">{requirementNotes.length ? "先修條件請以校方資料為準。" : "目前未列先修條件。"}</p>}
      </section>
      <div className="learning-graph-connectors" aria-hidden="true">
        <svg viewBox="0 0 100 100" preserveAspectRatio="none">
          {prerequisites.map((branch, index) => {
            const y = (index + 0.5) * 100 / prerequisites.length;
            return <path key={branch.key} data-status={branch.status} d={`M0 ${y} C44 ${y} 56 50 100 50`} />;
          })}
        </svg>
      </div>
      <div className="learning-goal-node" data-school={selected.school}>
        <div className="learning-goal-meta">
          <span>目標課程</span>
          <div className="learning-goal-tools">
            <CourseComparison target={selected} courses={compare} catalog={catalog} onChange={changeComparison} schoolLabels={schoolLabel} />
            <span>{schoolLabel[selected.school]}</span>
          </div>
        </div>
        <h2>{selected.title}</h2>
        <p>{selected.code}・{selected.unit}</p>
        {prerequisites.length > 1 && <p>各組官方先修條件皆須符合。</p>}
        {requirementNotes.map((note) => <p key={note}>{note}</p>)}
        <button className="path-inline-detail" onClick={() => openDetails(selected)}><BookOpen size={14} />查看課程詳情</button>
      </div>
      <div className="learning-forward-arrow" aria-hidden="true">{continuations.length > 0 && <ArrowRight size={20} />}</div>
      <LearningContinuations continuations={continuations} openDetails={openDetails} setSelected={setSelected} />
    </div>
    {related.length > 0 && <details className="learning-related-topics">
      <summary>探索共同主題</summary>
      <p>{sharedTopicExplanation}</p>
      <div className="learning-related-grid">
        {related.map((branch) => <MapBranchCard key={branch.key}
          branch={branch} targetSchool={selected.school} setSelected={setSelected} openDetails={openDetails} />)}
      </div>
    </details>}
  </section>;
}

function StudyProfilePanel({ profile }: { profile: NccuStudyProfile | null }) {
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

function RecommendationMap({ selected, setSelected, compare, catalog, branches, mapName, setMapName, openSignIn, restoreComparison }: {
  selected: Course; setSelected: (course: Course) => void; compare: ComparisonSlots<Course>; catalog: Course[]; branches: CourseMapBranch<Course>[];
  mapName: string; setMapName: (name: string) => void; openSignIn: () => void;
  restoreComparison: (courses: ComparisonSlots<Course>) => void;
}) {
  type SavedMap = { id: string; name: string; payload: string; createdAt: string; updatedAt: string };
  const [savedMaps, setSavedMaps] = useState<SavedMap[]>([]);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [mapStatus, setMapStatus] = useState("");
  const [needsSignIn, setNeedsSignIn] = useState(false);
  const [editingMapId, setEditingMapId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState("");
  const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null);

  const loadMaps = useCallback(async (signal?: AbortSignal) => {
    if (signal?.aborted) return;
    try {
      const response = await fetch("/api/maps", { signal });
      if (signal?.aborted) return;
      if (response.status === 401) {
        setSavedMaps([]);
        setNeedsSignIn(true);
        setMapStatus("登入後即可同步學習路徑");
        return;
      }
      if (!response.ok) throw new Error();
      const data = await response.json() as { maps: SavedMap[] };
      if (!signal?.aborted) {
        setNeedsSignIn(false);
        setSavedMaps(data.maps);
      }
    } catch {
      if (!signal?.aborted) setMapStatus("目前無法讀取已保存的路徑");
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    queueMicrotask(() => void loadMaps(controller.signal));
    return () => controller.abort();
  }, [loadMaps]);

  const saveMap = async () => {
    if (needsSignIn) { openSignIn(); return; }
    setMapStatus("儲存中…");
    try {
      const response = await fetch("/api/maps", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: mapName, payload: { selectedId: selected.id, compareIds: compare.map((item) => item?.id ?? null), courseIds: branches.flatMap((branch) => branch.courses.map((course) => course.id)) } }) });
      if (response.status === 401) {
        setNeedsSignIn(true);
        setMapStatus("登入後即可同步學習路徑");
        openSignIn();
        return;
      }
      if (!response.ok) throw new Error();
      setMapStatus("已儲存到你的帳號");
      await loadMaps();
      setHistoryOpen(true);
    } catch { setMapStatus("儲存失敗，請稍後再試"); }
  };
  const renameMap = async (map: SavedMap, name: string) => {
    name = name.trim();
    if (!name) return;
    const response = await fetch(`/api/maps/${map.id}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ name }) });
    if (response.ok) { await loadMaps(); setEditingMapId(null); setEditingName(""); }
  };
  const deleteMap = async (map: SavedMap) => {
    const response = await fetch(`/api/maps/${map.id}`, { method: "DELETE" });
    if (response.ok) { await loadMaps(); setDeleteConfirmId(null); }
  };
  const openMap = (map: SavedMap) => {
    try {
      const payload = JSON.parse(map.payload) as { selectedId?: string; compareIds?: unknown };
      const course = catalog.find((item) => item.id === payload.selectedId)
        ?? featuredMapCourses.find((item) => item.id === payload.selectedId);
      if (!course) { setMapStatus("這筆路徑的目標課程目前無法載入"); return; }
      const comparison = Array.isArray(payload.compareIds) ? payload.compareIds : [];
      const first = catalog.find((item) => item.id === comparison[0] && item.id !== course.id) ?? null;
      const second = catalog.find((item) => item.id === comparison[1] && item.id !== course.id && item.id !== first?.id) ?? null;
      setSelected(course);
      restoreComparison([first, second]);
      setMapName(map.name);
      setMapStatus(`已載入「${map.name}」`);
    } catch { setMapStatus("這筆學習路徑無法讀取"); }
  };
  return (
    <section className="mt-4">
      <h2 className="mb-5 text-2xl font-bold tracking-tight">管理學習路徑</h2>
      <div className="map-savebar mb-5 rounded-2xl border p-3 shadow-sm"><div className="flex flex-col gap-3 md:flex-row md:items-center"><div className="flex min-w-0 flex-1 items-center gap-2"><Save size={16} /><input aria-label="學習路徑名稱" className="map-name-input min-w-0 flex-1 rounded-xl border px-3 py-2 text-sm outline-none" value={mapName} onChange={(event) => setMapName(event.target.value)} maxLength={80} /></div><button className="save-map-button rounded-xl px-4 py-2.5 text-xs font-bold" onClick={saveMap}>儲存目前路徑</button><button className="history-button flex items-center justify-center gap-2 rounded-xl border px-4 py-2.5 text-xs font-bold" onClick={() => needsSignIn ? openSignIn() : setHistoryOpen((open) => !open)}><History size={15} />已保存路徑 <span>{savedMaps.length}</span></button></div>{mapStatus && <p className="mt-2 text-[11px] text-muted-foreground">{mapStatus}</p>}
        {historyOpen && <div className="mt-3 grid gap-2 border-t pt-3 md:grid-cols-2 xl:grid-cols-3">{savedMaps.length ? savedMaps.map((map) => <div key={map.id} className="saved-map-row flex items-center gap-2 rounded-xl border p-3">{editingMapId === map.id ? <><input aria-label="新的地圖名稱" className="map-name-input min-w-0 flex-1 rounded-lg border px-2 py-1.5 text-xs" value={editingName} onChange={(event) => setEditingName(event.target.value)} autoFocus /><button aria-label="保存名稱" className="mini-action" onClick={() => renameMap(map, editingName)}><Check size={13} /></button><button aria-label="取消改名" className="mini-action" onClick={() => setEditingMapId(null)}><X size={13} /></button></> : <><button className="min-w-0 flex-1 text-left" onClick={() => openMap(map)}><span className="block truncate text-xs font-bold">{map.name}</span><span className="mt-1 block text-[10px] text-muted-foreground">{new Date(map.updatedAt).toLocaleString("zh-TW")}</span></button><button aria-label="重新命名" className="mini-action" onClick={() => { setEditingMapId(map.id); setEditingName(map.name); setDeleteConfirmId(null); }}><Pencil size={13} /></button>{deleteConfirmId === map.id ? <button aria-label="確認刪除" className="mini-action danger confirm-delete" onClick={() => deleteMap(map)}>確定</button> : <button aria-label="刪除地圖" className="mini-action danger" onClick={() => { setDeleteConfirmId(map.id); setEditingMapId(null); }}><Trash2 size={13} /></button>}</>}</div>) : <p className="py-3 text-xs text-muted-foreground">尚無紀錄，替目前路徑命名後儲存。</p>}</div>}
      </div>
    </section>
  );
}
