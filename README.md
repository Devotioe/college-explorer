# College Explorer — Course Compass

一個以清華大學與政治大學課程為示範資料的跨校課程探索、比較與推薦地圖系統。學生可以用課名、課號或自然語言概念尋找課程，理解課程之間的主題關聯，並建立自己的跨領域學習地圖。

## Why this project

大學課程資訊通常分散在不同校系與選課系統中，學生也不一定知道該使用哪些正式課程名稱搜尋。College Explorer 希望解決以下問題：

- 將「我想做 APP」之類的學習目標延伸成相關學術領域與課程。
- 呈現基礎、進階及跨領域課程之間的關係。
- 集中探索不同學校與系所的課程資訊。
- 讓推薦結果附帶可理解的原因，而不只是一個分數。
- 保存 AI 學習路徑（`ai_learning_paths`），協助後續學習規劃。

## Current MVP

- 清大 × 政大課程探索介面
- 關鍵字搜尋與伺服器端概念推薦，附課程大綱或簡介的命中片段
- 學校、課程層級與授課語言篩選
- 課程詳情與課程關聯說明
- 兩門相容課程比較
- 互動式課程地圖（在「探索」的「課程地圖」），追溯兩校可解析的官方先修、比對政大修課紀錄並排出逐學期順序
- 依已收錄的系所及入學年度比對系定必修
- 瀏覽器端的課程收藏清單
- 亮色／暗色主題與響應式版面
- Cloudflare D1 課程資料與分批 bootstrap
- 使用網站 Email 帳號儲存、載入、改名及刪除 AI 學習路徑（含手動排序與換課），個人檔案的「我的學習路徑」集中管理
- Email／密碼註冊、登入與安全工作階段（scrypt、相容既有 PBKDF2 帳號、HttpOnly cookie）
- 在瀏覽器直接匯入政大 `exportStudentData.json`，用同一個核對畫面確認後儲存課程
- 政大成績單 PDF／圖片 OCR、上下學期成績並排核對與保存
- 每份已確認成績單有專屬結果頁，列出科目、開課系所與修課最多系所的吉祥物，並列時會一併顯示
- 課程詳情優先顯示課程簡介與學習成效重點，可展開原文
- 政大開課班次按學期列出完整課號、教師、授課語言與時間，並可用班次課號搜尋
- 政大課程詳情依教師整理多篇 Dcard 修課心得，顯示教學、作業、評量、修課建議和原文連結
- 課程、開課班次、主題與 AI 學習路徑的 Drizzle schema/migrations

目前課程探索資料共 4,804 門：清大 2,353 門、政大 2,451 門。清大基本課表來自校方每日更新的開放 JSON，並以 NTHUMods 公開索引補充 1,872 門可取得的課程大綱；政大資料則包含歷年代表課程、簡介、目標與大綱連結。Dcard 評價覆蓋率與配對結果見 `data/dcard/processed/quality-report.json`。

## Architecture

- Next.js 16 / React 19 / TypeScript
- Vinext + Vite
- Tailwind CSS / shadcn UI
- Cloudflare Workers + D1
- Drizzle ORM

### 技術棧

| 層級 | 使用技術 |
| --- | --- |
| 前端 | React 19、Next.js 16 App Router 寫法（頁面與 API route）、Tailwind CSS 4、shadcn/ui 元件（`components/ui`，Radix UI / Base UI）、lucide-react 圖示、pdfjs-dist（在瀏覽器把成績單 PDF 轉成影像） |
| 執行框架 | vinext（以 Vite 8 執行 Next.js 風格的 App Router）＋ `@cloudflare/vite-plugin`，正式環境跑在 Cloudflare Workers（`worker/index.ts`） |
| 後端 API | `app/api/**/route.ts`，在 Worker 內執行；用 zod 驗證部分請求 |
| 資料庫 | Cloudflare D1（SQLite，binding 名稱 `DB`），以 Drizzle ORM 存取，migrations 在 `drizzle/` |
| 課程資料 | 隨程式碼提交的 JSON 快照（`data/`），建置時打包進 Worker |
| 成績單 OCR | OpenAI Responses API（伺服器端呼叫）；本機開發時另以 Python + OpenCV（`scripts/transcript-preprocess.py`）做影像前處理 |
| 測試 | Node.js 內建 test runner（`tests/*.test.mjs`）、Python `unittest`（`tests/test_transcript_preprocess.py`） |

專案由 OpenAI Sites 的 vinext 範本建立（`package.json` 名稱仍是 `site-creator-vinext-starter`），`.openai/hosting.json` 設定 D1 binding 為 `DB`。`lib/connector*`、`scripts/connector-preview/` 與 `components/connector-error.tsx` 屬於範本的 connector 預覽機制，目前的課程功能沒有使用。

### 架構圖

```mermaid
flowchart LR
  subgraph Browser["瀏覽器"]
    UI["app/page.tsx<br/>探索（列表／課程地圖）／學習路徑／收藏／課表"]
    TR["components/transcript-dialog.tsx<br/>+ lib/transcript-scan-client.ts<br/>pdfjs 轉圖、成績核對"]
    RESULT["app/transcripts/[id]/page.tsx<br/>成績單結果頁（伺服器元件）"]
    LS[("localStorage<br/>收藏、課表、主題")]
  end

  subgraph Dev["本機開發（Vite dev server）"]
    PRE["/__course_compass/transcript-preprocess<br/>scripts/vite/transcript-preprocess-plugin.mjs"]
    PY["scripts/transcript-preprocess.py<br/>Python + OpenCV"]
  end

  subgraph Worker["Cloudflare Worker（worker/index.ts → vinext）"]
    COURSES["/api/courses<br/>/api/courses/:id<br/>/api/courses/bootstrap"]
    SEM["/api/semantic-search<br/>lib/course-recommendations.ts"]
    AUTH["/api/auth/*<br/>lib/password-auth.ts"]
    OCR["/api/ocr/transcript<br/>/api/ocr/transcript/course-titles"]
    TRANS["/api/transcripts*<br/>lib/transcript-library.ts"]
    DATA[("data/*.json 快照<br/>course-seed、offerings、<br/>continuations、curricula、Dcard…")]
  end

  D1[("Cloudflare D1<br/>courses、course_offerings、course_topics、<br/>password_users、password_sessions、<br/>transcript_*")]
  OPENAI["OpenAI Responses API"]

  UI -->|fetch| COURSES
  UI -->|有查詢字串時| SEM
  UI --> AUTH
  UI --> TRANS
  UI <--> LS
  TR -->|每頁影像| PRE --> PY
  TR -->|校正後影像| OCR
  TR -->|確認後保存| TRANS
  RESULT --> TRANS
  COURSES --> D1
  COURSES -.->|詳情補充| DATA
  SEM --> DATA
  AUTH --> D1
  TRANS --> D1
  TRANS -.-> DATA
  OCR --> OPENAI
  OCR -.->|課名配對| DATA
```

### 目錄結構

```text
app/
  page.tsx                  首頁（"use client"），以 view 狀態切換探索、學習路徑、收藏、課表
  layout.tsx                根版面與 metadata
  transcripts/[id]/page.tsx 已確認成績單的結果頁（伺服器元件，需登入）
  api/
    courses/                課程列表、詳情、seed 匯入 bootstrap
    semantic-search/        自然語言概念檢索
    auth/                   註冊、登入、登出、目前使用者
    ocr/transcript/         成績單 OCR 與課名校正
    transcripts/            已確認成績單的保存、清單與管理
components/                 課程比較、課表、學習路徑／系定必修、成績單對話框
components/ui/              shadcn/ui 元件
hooks/use-course-catalog.ts 課程 bootstrap、完整目錄載入、分頁探索
lib/                        領域邏輯（搜尋推薦、課程地圖、必修、成績單解析、修課分析、帳號）
data/                       課程與評價資料快照（JSON、CSV、SQLite 存檔）
db/                         Drizzle schema 與 D1 連線（getDb）
drizzle/                    D1 migrations（0000–0007）
scripts/                    資料更新腳本、OCR 前處理、vinext／Sites 工具腳本
tests/                      單元測試
worker/index.ts             Worker 進入點，轉交給 vinext 的 fetch handler
vite.config.ts              vinext、Sites、OCR 前處理、Cloudflare 外掛設定
```

### 前端

- `app/page.tsx` 是單一 client component，用 `useState` 管理 `view`（`discover`、`map`、`favorites`、`plan`），沒有另外的狀態管理或路由函式庫。`/?view=map` 開啟學習路徑（AI 路徑與已儲存的路徑）。「探索」有兩種方式，`exploreMode` 為 `list`（課程列表）或 `map`（課程地圖：目標課、官方先修與後續課程、系定必修）；`/?mode=map` 直接開啟探索的課程地圖，舊的 `?map=<id>` 連結（已儲存的課程地圖已移除）只會開啟課程地圖，課程詳情的「設為學習地圖目標」也會切到這裡。以前放在學習路徑頁上方的課程地圖已搬到探索，舊的 `/?view=map` 連結仍可用，只是不再顯示課程地圖。
- 課程資料透過 `hooks/use-course-catalog.ts` 取得：
  - `useCourseCatalogBootstrap`：呼叫 `/api/courses/bootstrap`，必要時分批把 seed 匯入 D1。
  - `useCourseDiscovery`：探索頁分頁查詢。有查詢字串時先呼叫 `POST /api/semantic-search`，沒有結果或失敗時改用 `GET /api/courses?q=`。
  - `useFullCourseCatalog`：學習路徑、收藏、課表需要時，以每頁 500 筆載入完整課程目錄。
- 收藏（`course-compass-favorites`）、課表（`course-compass-plan`）與主題（`course-compass-theme`）存在瀏覽器 `localStorage`。
- 登入後，首頁以 `GET /api/transcripts?summary=1` 取得成績單清單、目前分析來源與其修課分析（`studyProfile`），供學習路徑比對已修課程。

### 後端 API

| 路徑 | 說明 | 資料來源 |
| --- | --- | --- |
| `GET /api/courses` | 課程分頁、關鍵字搜尋與學校／層級／語言篩選 | D1 |
| `GET /api/courses/:id` | 課程詳情、簡介與學習成效重點、政大開課班次、Dcard 教師心得 | D1 + `data/` 快照 |
| `GET\|POST /api/courses/bootstrap` | 查詢及分批匯入 seed 到 D1 | `data/course-seed.json` |
| `POST /api/semantic-search` | 自然語言概念檢索，回傳命中來源片段 | `data/course-seed.json` |
| `POST /api/auth/register\|login\|logout`、`GET /api/auth/me` | Email／密碼帳號與工作階段 | D1 |
| `GET\|POST /api/learning-path/saved`、`GET\|PATCH\|DELETE /api/learning-path/saved/:id` | 已儲存的 AI 學習路徑：列表、建立、開啟、改名／儲存修改、刪除（全部限本人，未登入回 401） | D1 `ai_learning_paths` |
| `POST /api/learning-path/ai` | AI 學習路徑（延伸模式只挑新增的課並排進剩餘空間）：拆解目標、檢索候選課、挑課並排學期（登入時排除已修課） | OpenAI + `data/course-seed.json` + D1 成績單 |
| `POST /api/learning-path/ai/skills` | AI 學習路徑第一步：拆解目標、判斷程度，並針對不確定的能力產生問卷（回傳簽章 token）；可帶 `current`（目前的路徑）讓 AI 判斷延伸或換新目標，`mode` 可強制指定 | OpenAI + D1 成績單 |
| `POST /api/ocr/transcript` | 成績單方向判斷與課程欄位 OCR（需登入） | OpenAI + 政大課程目錄 |
| `POST /api/ocr/transcript/course-titles` | 以政大課程目錄校正 OCR 課名（需登入） | 政大課程目錄 |
| `GET\|POST /api/transcripts` | 列出及保存使用者確認後的成績單課程（需登入） | D1 |
| `GET /api/transcripts?summary=1` | 成績單清單、目前分析來源及修課分析（需登入） | D1 |
| `GET\|PATCH\|DELETE /api/transcripts/:id` | 讀取、重新命名、設為分析來源或刪除成績單（需登入） | D1 |

補充：

- 語意搜尋並非 embedding 或 LLM，而是 `lib/course-recommendations.ts` 內建的中英文概念與別名規則加權比對。
- `POST /api/courses/bootstrap` 沒有管理權限限制（見「Current limitations」）。

### 資料

**D1 資料表**（`db/schema.ts`）

| 資料表 | 內容 |
| --- | --- |
| `courses` | 課程主檔：學校、課號、中英文課名、開課單位、學分、層級、主題、簡介、目標、先修、大綱連結等 |
| `course_offerings` | seed 內的開課資訊（學期、班次、教師、語言、時間） |
| `course_topics` | 課程與主題對照 |
| `password_users`、`password_sessions` | Email 帳號（PBKDF2 雜湊）與工作階段（HttpOnly cookie `course_compass_session`） |
| `recommendation_maps` | 舊的個人推薦地圖資料。課程地圖已不再儲存，這張表保留但不再使用（不刪除，也不改既有 migration） |
| `ai_learning_paths` | 已儲存的 AI 學習路徑：名稱、目標、學期數、學分上限、課程數、完整結果 JSON（含手動排序 `manualLayout` 與換課 `swaps`）、建立／更新時間；隨帳號刪除而刪除 |
| `transcript_uploads`、`transcript_course_rows` | 已確認的成績單（檔名、本科系、入學年度）與其課程列（學期、課名、課號、學分、成績） |
| `transcript_analysis_sources` | 每位使用者目前用來分析的成績單 |

**靜態資料快照**（`data/`）

| 檔案 | 內容 |
| --- | --- |
| `course-seed.json` | 課程探索主資料，共 4,804 門（政大 2,451、清大 2,353），每筆含 `course` 與 `offerings` |
| `nccu-course-index.json` | 政大課程索引 |
| `nccu-offerings.json` | 政大 111-1 至 115-1 官方開課班次快照 |
| `nccu-transcript-catalog.json` | 成績單課名配對用的政大歷年課程目錄（100-1 至 115-1） |
| `nccu-undergraduate-curricula.json` | 政大各系學士班必修科目表 |
| `course-continuations.json` | 課程地圖的延伸課程建議（由 `npm run courses:continuations` 產生） |
| `course-highlights.json`、`course-english-highlights.json` | 人工整理的課程重點與英文摘要 |
| `nccu-accounting-course-supplements.json` | 政大會計相關課程補充 |
| `nthu-course-syllabus.json` | 清大課程大綱 |
| `nccu_courses/` | 政大歷年課程原始 CSV／XLSX |
| `dcard/` | Dcard 心得蒐集、清理與發布結果（`processed/published.json`） |

### 主要資料流

**課程探索**

1. `scripts/` 的資料更新腳本產生 `data/course-seed.json` 等快照。
2. 首頁載入時，`/api/courses/bootstrap` 檢查 D1 的課程數是否與 seed 一致，不一致就分批匯入。
3. 探索頁依查詢字串走語意檢索或 D1 關鍵字查詢，回傳的列表項目由 `lib/course-list-item.ts` 補上延伸建議、政大班次課號等。
4. 開啟課程詳情時呼叫 `/api/courses/:id`，合併 D1 內容與快照中的重點、開課班次和 Dcard 心得。

**學習路徑與必修**

- `lib/course-map.ts` 依先修條件、主題關聯與 `course-continuations.json` 建立前置分支、延伸建議與逐學期順序，並比對成績單已修課程。
- `lib/curricula.ts` 合併已核對的系定必修與 `nccu-undergraduate-curricula.json`，由 `components/course-roadmap.tsx` 顯示系定必修進度。

**成績單 OCR 與修課分析**

1. 瀏覽器（`lib/transcript-scan-client.ts`）用 pdfjs 把 PDF 轉成影像。
2. 本機開發時，影像送到 Vite 的 `/__course_compass/transcript-preprocess`，由 `scripts/transcript-preprocess.py` 以 OpenCV 校正、增強並偵測表格欄位。這個端點只在 `npm run dev` 提供，且只接受本機請求。
3. 校正後的影像送到 `POST /api/ocr/transcript`，伺服器以 `OPENAI_API_KEY` 呼叫 OpenAI Responses API 的結構化輸出，再用政大課程目錄比對課名；課名校正另呼叫 `/api/ocr/transcript/course-titles`。
4. 使用者在對話框核對學期、課名、學分與成績後，`POST /api/transcripts` 保存到 D1。原始檔不會寫入資料庫。
5. `lib/transcript-library.ts` 讀取確認後的課程列，交給 `lib/nccu-study-profile.ts` 分析系所分布與吉祥物；`/transcripts/[id]` 顯示結果頁。

### 環境變數與設定

| 名稱 | 用途 |
| --- | --- |
| `OPENAI_API_KEY` | 成績單 OCR 呼叫 OpenAI 的金鑰。本機放在根目錄 `.dev.vars`，部署時設為 Worker Secret |
| `OPENAI_OCR_MODEL` | 選填，指定 OCR 模型，預設 `gpt-4.1` |
| `OPENAI_LEARNING_PATH_MODEL` | 選填，指定 AI 學習路徑模型，預設 `gpt-4.1-mini`（同樣使用 `OPENAI_API_KEY`） |
| `OPENAI_LEARNING_PATH_SKILLS_MODEL` | 選填，第一階段（目標拆成能力）的模型；未設定時沿用 `OPENAI_LEARNING_PATH_MODEL`，再預設 `gpt-4.1-mini` |
| `OPENAI_LEARNING_PATH_SELECT_MODEL` | 選填，第二階段（挑課與排序）的模型；未設定時沿用 `OPENAI_LEARNING_PATH_MODEL`，再預設 `gpt-4.1-mini` |
| `OPENAI_LEARNING_PATH_SKILLS_REASONING` / `OPENAI_LEARNING_PATH_SELECT_REASONING` | 選填，推理強度 `minimal`／`low`／`medium`／`high`；只有該階段模型支援推理（gpt-5 系列、o 系列）時才送出 `reasoning: { effort }` |
| `COURSE_COMPASS_PYTHON` | 選填，本機 OCR 前處理使用的 Python 路徑；未設定時 macOS／Linux 使用 `python3` |

`.dev.vars` 與 `.env*` 已列入 `.gitignore`。Worker 可用的 binding 與變數型別定義在 `cloudflare-env.d.ts`（`DB`、`BUCKET`、`OPENAI_API_KEY`、`OPENAI_OCR_MODEL`、`OPENAI_LEARNING_PATH_MODEL`）。

### 測試

```bash
node --experimental-strip-types --test tests/*.test.mjs
python -m unittest discover -s tests -p 'test_*.py'
```

第一行涵蓋搜尋推薦、課程地圖、課表、課程比較、必修、政大開課班次、修課分析、成績單核對與 Dcard 資料處理等 `lib/` 模組。第二行測試 OCR 前處理腳本，請用已安裝 OpenCV 與 NumPy 的 Python 執行。Python 測試會產生 `__pycache__/` 資料夾，目前未列入 `.gitignore`。

主要 API：

- `GET /api/courses`：課程分頁、搜尋與條件篩選
- `GET /api/courses/:id`：課程詳情、簡介與學習成效重點，以及通過配對檢查的政大 Dcard 教師心得
- `GET|POST /api/courses/bootstrap`：查詢及分批匯入 seed
- `GET|POST /api/learning-path/saved`、`GET|PATCH|DELETE /api/learning-path/saved/:id`：已儲存的 AI 學習路徑（只處理目前登入者自己的資料）
- `POST /api/semantic-search`：用公開課程資料中的課名、標籤、完整簡介及目標／大綱檢索，依命中概念和欄位排序並回傳來源片段
- `POST /api/auth/register|login|logout`、`GET /api/auth/me`：帳號與登入工作階段（`user.homeSchool` 是本校）
- `PATCH /api/auth/settings`：設定本校，body `{ homeSchool: "NCCU" | "NTHU" }`；未登入回 401，值不合法回 400
- `POST /api/ocr/transcript`：成績單 OCR 與政大課程比對
- `POST /api/ocr/transcript/course-titles`：以政大課程目錄校正 OCR 課名
- `GET|POST /api/transcripts`：列出及保存使用者確認後的成績單課程
- `GET /api/transcripts?summary=1`：讀取成績單清單、目前分析來源及修課分析
- `GET|PATCH|DELETE /api/transcripts/:id`：讀取、重新命名、設為分析來源或刪除成績單

## 本機開發與成績單 OCR

### 1. 取得專案並安裝 Node.js 依賴

準備 Git、Node.js `>=22.13.0`（建議 Node.js 24）和 Python 3.12。第一次下載時，在終端機執行下列指令。已經有專案的同學，在原本的 `college-explorer` 資料夾內執行 `git pull` 和 `npm run install:ci` 即可。

```bash
git clone https://github.com/Devotioe/college-explorer.git
cd college-explorer
npm run install:ci
```

以下指令都在 `college-explorer` 根目錄執行。

### 2. 建立 OCR 的 Python 虛擬環境

網站會呼叫本機的 Python 和 OpenCV，為 PDF 轉出的每頁影像或上傳的圖片做校正。虛擬環境放在 Git 已忽略的 `work/ocr-venv`。用 `COURSE_COMPASS_PYTHON` 指向環境內的 Python，可以直接使用該環境，無須啟用它。[Python 虛擬環境文件](https://docs.python.org/3.12/library/venv.html)

**Windows PowerShell**

```powershell
py -3.12 -m venv work/ocr-venv
$env:COURSE_COMPASS_PYTHON = (Resolve-Path .\work\ocr-venv\Scripts\python.exe).Path
& $env:COURSE_COMPASS_PYTHON -m pip install -r requirements-ocr.txt
& $env:COURSE_COMPASS_PYTHON -c 'import cv2, numpy; print(cv2.__version__, numpy.__version__)'
```

Windows 若未安裝 `py` 啟動器，可用 Python 3.12 的 `python -m venv work/ocr-venv` 取代第一行。已用 `uv` 管理 Python 的同學，也可先執行 `uv python install 3.12`，再用 `uv venv --seed --python 3.12 work/ocr-venv` 取代第一行。

**macOS 或 Linux**

```bash
python3.12 -m venv work/ocr-venv
export COURSE_COMPASS_PYTHON="$PWD/work/ocr-venv/bin/python"
"$COURSE_COMPASS_PYTHON" -m pip install -r requirements-ocr.txt
"$COURSE_COMPASS_PYTHON" -c 'import cv2, numpy; print(cv2.__version__, numpy.__version__)'
```

最後一行應印出 OpenCV 和 NumPy 的版本。請在同一個終端機執行後面的 `npm run dev`。下次開新終端機，只要再設定 `COURSE_COMPASS_PYTHON` 即可沿用已安裝的虛擬環境。

### 3. 設定自己的 OpenAI API 金鑰

在 OpenAI Platform 的專案中建立自己的金鑰。如果選 **Restricted**，先將 **Model capabilities** 設為 **Request**，再將下方的 **Responses (`/v1/responses`)** 設為 **Write**。OCR 會直接把影像附在 Responses 請求中，**Files** 和 **List models** 可以留在 **None**。[建立 API 金鑰](https://platform.openai.com/api-keys) · [OpenAI 權限文件](https://developers.openai.com/api/docs/guides/rbac)

在專案根目錄建立名為 `.dev.vars` 的純文字檔，將金鑰貼在等號後。檔案應和 `package.json` 同一層，Windows 上請確認副檔名沒有變成 `.txt`。

```dotenv
OPENAI_API_KEY=在這裡貼自己的金鑰
```

OCR 預設使用 `gpt-4.1`。如需指定其他模型，可在 `.dev.vars` 加上 `OPENAI_OCR_MODEL`，模型須可接受影像並支援 Responses API 的結構化輸出。Git 已忽略 `.dev.vars`，請把金鑰留在自己的設定檔中。修改該檔後，停止並重啟 `npm run dev`。OpenAI API 有獨立的用量與帳務設定，專案需有可用額度。[API 帳務說明](https://help.openai.com/en/articles/9039756-managing-billing-for-chatgpt-and-the-api-platform)

### 4. 初始化本機 D1 並啟動網站

第一次啟動前，依[本機 D1 初始化](#本機-d1-初始化)執行建置及資料表 migrations。本機 D1 模擬器把資料保存在 `.wrangler/state`，每位同學都可以使用自己的本機資料庫。

回到已設定 `COURSE_COMPASS_PYTHON` 的終端機執行：

```bash
npm run dev
```

開啟 [http://127.0.0.1:5173/](http://127.0.0.1:5173/)。第一次開啟時，首頁會從 repo 附帶的資料分批匯入課程，等課程列表顯示後再使用。實際連接埠以終端機印出的 `Local` 網址為準。

### 5. 測試成績單辨識

1. 按 **登入 / 註冊**，用 Email 和密碼註冊並登入本機網站。
2. 按 **上傳成績單**，選擇一份政大成績單或不含個資的測試樣本。支援 PDF、JPG、PNG、WebP，單檔上限 10 MB。
3. 按 **開始 OCR**，等畫面顯示 **核對科目與學期成績**。核對學期、課名、學分和成績後，再按確認按鈕保存。

辨識需要連到 OpenAI API，送出的內容包含供辨識的成績單影像。確認保存後，本機 D1 會記錄課程列與檔名等資料，原始檔不會寫進資料庫。

### 常見問題

| 畫面或訊息 | 檢查方式 |
| --- | --- |
| 找不到 Python 或 OpenCV | 在啟動 `npm run dev` 的同一個終端機設定 `COURSE_COMPASS_PYTHON`，並重新執行 `import cv2, numpy` 的檢查指令。 |
| `no such table` 或註冊失敗 | 確認已把 migrations 套用到 `DB`，且命令包含 `--local --persist-to .wrangler/state`。 |
| `OCR 尚未設定 OPENAI_API_KEY` | 確認根目錄的檔名為 `.dev.vars`、內容已存檔，然後重啟 `npm run dev`。 |
| `OCR 服務暫時無法使用` | 確認電腦能連到 `api.openai.com`，金鑰有效，且專案允許呼叫模型與 Responses API。 |
| `OCR 的 OpenAI API 額度已用完` | 檢查建立金鑰的 OpenAI API 專案所屬組織的帳務與額度。 |

部署到線上時，在 Cloudflare Worker 的 **Secrets** 另外設定 `OPENAI_API_KEY`。本機 `.dev.vars` 用於本機開發。

### 更新清大資料

```bash
node scripts/refresh-nthu-course-seed.mjs
node scripts/refresh-nthu-course-syllabi.mjs
```

第一步下載清大官方每日開放課程 JSON 並保留政大資料；第二步以可續傳快取補充公開課程大綱。清大官方查詢頁有圖片驗證碼，因此大綱更新使用 NTHUMods 所整理的公開索引，並在每筆課程保留來源標示。

## 課程簡介與學習成效

課程詳情 API 提供原文 `description`、`objectives`，以及可供之後文字比對的 `descriptionPoints`、`objectivePoints`。頁面優先顯示人工整理的重點，其餘課程從來源文字擷取重點，同時提供原文。清大部分學習成效來自完整課程大綱，只有能從資料辨認的成效會列為重點。

更新政大課程原文時，從來源 CSV 重建資料。同步核對 `data/course-highlights.json` 內相關課程的人工重點。

## 政大開課班次

`data/nccu-offerings.json` 收錄現有政大課程目錄在 111-1 至 115-1 的官方開課班次。網站以這份快照補足代表課號，課程介紹與修課心得仍以原課程 ID 讀取。課表有異動時可執行 `node scripts/refresh-nccu-offerings.mjs` 更新快照。若只需重跑配對並沿用已下載的分院資料，可加上 `--reuse-cache`。

資料來源為政大[全校課程查詢系統](https://qrysub.nccu.edu.tw/)及教務處的[節次時間對照表](https://aca.nccu.edu.tw/zh/%E9%81%B8%E8%AA%B2%E8%A8%8A%E6%81%AF/%E8%AA%B2%E7%A8%8B%E8%B3%87%E8%A8%8A-1/%E5%90%84%E7%AF%80%E6%AC%A1%E4%B8%8A%E8%AA%B2%E6%99%82%E9%96%93%E5%B0%8D%E7%85%A7%E8%A1%A8?tmpl=component)。

成績單使用 `data/nccu-transcript-catalog.json` 配對歷年課程。執行 `node scripts/refresh-nccu-offerings.mjs --transcript-catalog` 可依政大目前公布的學期清單更新快照。

```bash
node scripts/build-nccu-course-index.mjs
node scripts/refresh-nccu-course-seed.mjs
```

課程地圖另外讀取 `data/course-continuations.json`。更新任一校課程資料後，執行 `npm run courses:continuations` 重新比對兩校課名、課綱與系列課程，並查看推薦覆蓋統計。頁面保留官方先修關聯與已核對的延伸課，另外顯示最多三門延伸建議。

## 更新政大 Dcard 教師評價

用 Node.js 22.13 以上版本執行以下指令。

```bash
node scripts/build-nccu-dcard-queries.mjs
node scripts/process-dcard-reviews.mjs
node --experimental-strip-types --test tests/*.test.mjs
```

搜尋清單涵蓋政大課表的課名、教師與開課系級，可用來找公開的政大板貼文。確認內文後，在 `data/dcard/new-public-sources.json` 登記原文連結、貼文標題、對應課號、教師及摘要，學期依貼文所述填寫。原文支持的教學、作業、評量和建議寫在 `details`。舊心得重新核對原文後，可依已發布心得 ID 在 `data/dcard/archive-review-details.json` 補充同樣的欄位。資料處理腳本會與既有 SQLite 存檔合併，依來源與配對結果產生可發布、待核對與排除清單。查不到可核對的評價時，課程頁會顯示空狀態。

課程詳情 API 讀取隨網站建置的 `data/dcard/processed/published.json`。`teacherReviews` 以課程 ID 取出心得，再依教師及原文連結分組。新增或撤下心得後，重新產生清單、建置並部署版本即可更新網站。Dcard 心得屬學生個人修課經驗，與推薦分數分開。

## Build and verification

```bash
npm run lint
npm run build
npm run start
```

目前 `npx tsc --noEmit` 與 `npm run build` 可成功完成。`npm run lint` 目前有 5 個錯誤（`app/transcripts/[id]/page.tsx` 使用 `<a>` 連到站內頁面，以及 `components/course-plan.tsx`、`components/course-roadmap.tsx` 的 React Compiler memoization 檢查）與 6 個警告。測試指令見[測試](#測試)。

## 本機 D1 初始化

新下載的專案先執行 `npm run build`，產生 Wrangler 使用的 `dist/server/wrangler.json`。接著在專案根目錄依順序執行下列七行，建立本機課程、帳號、地圖、成績單和學習路徑的資料表。這些指令可直接在 PowerShell、macOS 或 Linux 的終端機執行。

```bash
node --import ./scripts/sites-env.mjs ./node_modules/wrangler/bin/wrangler.js d1 execute DB --local --config dist/server/wrangler.json --persist-to .wrangler/state --file drizzle/0000_silly_apocalypse.sql
node --import ./scripts/sites-env.mjs ./node_modules/wrangler/bin/wrangler.js d1 execute DB --local --config dist/server/wrangler.json --persist-to .wrangler/state --file drizzle/0001_lethal_gressill.sql
node --import ./scripts/sites-env.mjs ./node_modules/wrangler/bin/wrangler.js d1 execute DB --local --config dist/server/wrangler.json --persist-to .wrangler/state --file drizzle/0002_sloppy_risque.sql
node --import ./scripts/sites-env.mjs ./node_modules/wrangler/bin/wrangler.js d1 execute DB --local --config dist/server/wrangler.json --persist-to .wrangler/state --file drizzle/0003_fearless_unicorn.sql
node --import ./scripts/sites-env.mjs ./node_modules/wrangler/bin/wrangler.js d1 execute DB --local --config dist/server/wrangler.json --persist-to .wrangler/state --file drizzle/0004_transcript_home_department.sql
node --import ./scripts/sites-env.mjs ./node_modules/wrangler/bin/wrangler.js d1 execute DB --local --config dist/server/wrangler.json --persist-to .wrangler/state --file drizzle/0005_transcript_analysis_source.sql
node --import ./scripts/sites-env.mjs ./node_modules/wrangler/bin/wrangler.js d1 execute DB --local --config dist/server/wrangler.json --persist-to .wrangler/state --file drizzle/0006_ai_learning_paths.sql
node --import ./scripts/sites-env.mjs ./node_modules/wrangler/bin/wrangler.js d1 execute DB --local --config dist/server/wrangler.json --persist-to .wrangler/state --file drizzle/0007_home_school.sql
```

已有本機資料庫的同學，只需依順序執行尚未套用的 migration。若修改了資料表結構並需要產生新的 migration，可執行 `npm run db:generate`。[Cloudflare D1 migrations 說明](https://developers.cloudflare.com/d1/reference/migrations/)

## AI 學習路徑（v1，政大）

在「學習路徑」頁輸入學習目標（例如「我想做 app」），選擇幾學期內修完與每學期要給這條路徑的學分，系統會從政大課程中挑課並排進接下來的學期。原則是只在需要語意理解的地方用 LLM，先修、開課學期、學分上限都由程式計算。

| 步驟 | 做法 | 程式 |
| --- | --- | --- |
| A. 拆解目標 | LLM 以 json_schema 輸出 2–6 項能力，每項含中英文搜尋關鍵字與 priority（1 核心、2 重要、3 延伸） | `skillPlanSchema`、`validateSkillPlan` |
| B. 檢索候選 | 不呼叫 LLM。每個關鍵字用既有的 `recommendCourses` 檢索政大課程，依能力優先度與排名合併成最多 48 門候選，同名課只留一門；登入且有匯入成績時排除已修過的課 | `collectCandidates` |
| C. 挑課 | LLM 只能從候選 id 中挑 6–12 門，回傳 skill、繁中 reason 與 order_reason、depends_on、alternatives、priority。伺服器端丟掉不在候選清單的 id，以及指向未被選中課程的 depends_on | `courseSelectionSchema`、`validateCourseSelection` |
| D. 排學期 | 純函式：depends_on 加上課綱官方先修（課名比對）決定先後；依 offeredTerms 推測通常上／下學期開；從下一個學期開始依學分上限排進 N 學期。排不下時保留高優先度課（先修課會繼承需要它的課的優先度），其餘列入「延伸選修・超出學期數」並寫明原因 | `scheduleLearningPath` |

- API：`POST /api/learning-path/ai`，body 為 `{ goal, skillsToken?, answers?, semesters?: 1–8（預設 4）, creditCap?: 2–25（預設 9）, startTerm?: "115-2", school?: "NCCU" }`。回傳 `skills`、`courses`（已帶先修與開課學期推測）以及預設的 `plan`。
- 前端：`components/ai-learning-path.tsx`。結果存在 localStorage（`course-compass-ai-learning-path`）。改學期數或學分上限時只在瀏覽器重跑 `scheduleLearningPath`，不會再呼叫 LLM。
- 已修課程：從登入者目前分析來源的成績單（`readTranscriptLibrary`）取得，用 `getCourseTranscriptStatuses` 對應課號與課名。及格、抵免，以及研究所課程有成績的課會排除，大學部不及格的課仍可推薦。不同系開的同名平行課程也一併排除。未登入或沒有匯入成績時不排除任何課。
- 開課學期推測：課程目錄與下學期開課快照只涵蓋部分下學期開課，只在上學期有紀錄不代表下學期不開，因此只有上學期紀錄、或上下學期都有紀錄的課都視為「開課學期不限」；只有下學期紀錄（或下學期紀錄至少是上學期的 4 倍）才視為「通常下學期開」；沒有紀錄則標為待確認並視為都可。
- 下一個學期：8 月到隔年 1 月規劃下學期（例如 2026/12 → 115-2），2 到 7 月規劃下一學年上學期。
- 學校：v1 只支援政大。成績匯入目前只支援政大，所以有成績的使用者一律以政大推薦；其他學校的請求會回 400。
- 環境變數：`OPENAI_API_KEY`（必填，未設定時回 503 與 `AI_NOT_CONFIGURED`）、`OPENAI_LEARNING_PATH_MODEL`（選填，預設 `gpt-4.1-mini`）。每次產生呼叫兩次 LLM（約 9–10k 輸入 token）。兩個階段可以分別指定模型：`OPENAI_LEARNING_PATH_SKILLS_MODEL`（第一階段）與 `OPENAI_LEARNING_PATH_SELECT_MODEL`（第二階段），未設定時沿用 `OPENAI_LEARNING_PATH_MODEL`；推理模型可用 `OPENAI_LEARNING_PATH_SKILLS_REASONING`／`OPENAI_LEARNING_PATH_SELECT_REASONING` 設定強度，並會自動保留足夠的輸出 token 上限避免 JSON 被截斷（截斷時回 502 與 `AI_OUTPUT_INCOMPLETE`）。回應的 `usage.calls` 會列出每階段的模型、輸入／輸出 token、推理 token（若有回報）與耗時。所有階段共用同一個 `OPENAI_API_KEY`。
- 排序理由：每門課除了 `reason`（為什麼適合這個目標）還有 `order_reason`（一句話說明在先後順序中的位置，著重依賴關係，不寫具體學期）。能力名稱一律使用繁體中文。
- 可替換課程：功能相近的課分成一組，只有一門進入路徑，其餘放在它的 `alternatives`（每項含 `course_id` 與一句 `note`）。分組先由程式預先做（見「預先分組」），LLM 只補判斷模糊的部分。伺服器端驗證：主要課必須在候選清單內，alternatives 可以是同組的相近課，不能同時在路徑和替換清單、也不能出現在兩個組。
- 預先分組（`lib/ai-learning-path-groups.ts`，不呼叫 LLM）：先正規化課名（去掉（一）（二）、概論、導論、入門、實習、基礎等字樣，全半形統一），只有課名相同或一個包含另一個（多出 3 字以內）的課才會互相比較，不同級數（（一）和（二））、實習和講授、初級和中級、大學部和研究所一律不比。比較時看課程目標的 TF-IDF 相似度（中文雙字詞＋英文詞）和課程主題標籤的重疊度：目標相似度夠高，或「課名相同且主題標籤重疊 ≥ 0.5」就歸為一組（取排名最前的當代表，其餘放進它的 alternatives）；課名相近但證據不足的標成「可能可替換」，連同課程目標一起交給 LLM 判斷。專題、研討、研究方法這類通用課名只在課程目標幾乎相同時才合併。實測發現真正可替換的入門課（程式設計、計算機程式設計、程式設計概論…）目標文字常是不同語言或不同程式語言，字面相似度只有 0.00–0.15，所以主題標籤是必要的輔助訊號。只有進入 LLM 的「分組代表」與「可能可替換」的課才附課程目標，其他候選只送 id、課名、學分、主題與截短的簡介，輸入 token 從約 17.5–19k 降到約 9k。
- 已修課程與禁選名單：伺服器在 LLM 之前先建立禁選名單——學生修過的課，加上和修過的課「高信心等價」（上述分組判定為同組、且是直接配對）的候選，整個從候選集移除，LLM 不可能選到（`buildBanList`）。已修課程另外放在給 LLM 的「已修課程背景」區段（課名＋簡短目標，其餘只列課名），唯讀、不可選，用來讓它跳過已會的基礎。LLM 回答後伺服器再丟掉任何禁選或已修的 id（`dropBannedCourses`）。回應的 `skipped` 列出略過的課與對應的已修課，前端以一行說明顯示。
- 程度判斷：步驟 A 會收到「學生背景」（已修課程與成績），每項能力多輸出 `current_level`（入門／有基礎／進階）、一句 `level_basis` 與 `level_confident`（修課紀錄是否足以明確判斷）。沒有任何資料就是入門且一律「不確定」。關鍵字會對應目前程度的下一步；對「有基礎」或「進階」的能力，只被這些能力命中的入門／概論／基礎類候選課（`skipFoundationCandidates`，候選不足 8 門時不過濾）會被濾掉，步驟 C 也會被告知各能力的程度。前端在能力標籤旁顯示「目前：有基礎」與判斷依據。
- 針對目標的小問卷（取代舊的通用問卷）：流程分兩步，總共仍只有兩次 LLM 呼叫。第一步 `POST /api/learning-path/ai/skills` 跑步驟 A，除了能力與程度，還讓模型針對 `level_confident=false` 的能力出 2–5 題貼近目標的單選題（json_schema：`questions[]` 的 `skill`、`question`、`options[{label, level}]`），每個選項對應一個程度。伺服器用 `validateStageOne` 驗證：題目只留給「不確定」的能力、每能力最多一題、2–4 個有效選項、最多 5 題；沒有成績單時所有能力都算不確定。回傳 `skills`、`questions` 與一個簽章 token（`lib/ai-learning-path-token.ts`，HMAC-SHA256，金鑰由 `OPENAI_API_KEY` 衍生，30 分鐘有效，綁定目標與使用者，內含已驗證的步驟 A 結果與用量）。沒有任何題目時前端直接進第二步，不跳視窗；有題目時跳出 shadcn Dialog，每題可選答案或「略過這題」，也可以「全部略過」。第二步 `POST /api/learning-path/ai` 帶 `skillsToken` 與 `answers`（`{題目 id: 選項序號}`）：伺服器驗證 token（偽造、過期、換目標或換使用者回 400 `STAGE_ONE_INVALID`），不重跑步驟 A，用 `applyAnswers` 把答案決定性地套到程度上——修課紀錄已能明確判斷（`confident`）的能力不會被答案改動（修課紀錄優先），其餘能力的程度與依據改為「你的回答：「…」」，再接檢索、步驟 C 與排課。不帶 token 直接呼叫主 API 時，步驟 A 會在內部執行、不問問題。舊版通用問卷（經驗、數學、風格、負擔、補充）已移除；舊的 localStorage 問卷答案（`course-compass-ai-learning-path-questionnaire`）會在載入時清掉，舊的已存路徑結果照常可用。
- 在既有路徑上產生（延伸或換新目標）：畫面上有路徑（剛產生的、或從儲存清單載入的）時按「產生」，第一步會把目前路徑的精簡摘要（目標、能力與程度、每學期的課程 id 與課名）連同這次輸入一起交給 AI，由 AI 在同一次呼叫裡回傳 `mode`（`extend` 延伸／`replace` 換新目標）和一句 `mode_reason`（目標幾乎相同視為重新產生，沒把握時選 replace）。沒有目前路徑時一律是 replace，行為和以前一樣。
  - 延伸：既有的每一門課、包含你手動拖曳與換課後的位置都鎖定不動；能力清單合併（同名能力沿用原本的程度，只有新能力才會被問小問卷）；候選課排除既有路徑的課和已修課；第二步只挑「要新增的課」，先修（depends_on）可以指向既有的課；新課由 `extendLearningPath`（`lib/ai-learning-path.ts`，內部用 `scheduleLearningPath` 的 `locked` 參數）排進各學期剩下的學分空間，一樣遵守學分上限、先修在前、開課學期與學期數，排不下的放延伸選修。回應的 `extension` 帶新的完整排課與新增／排不下的數量，前端把新課接在原有課程後面，結果仍連結在載入的那條儲存路徑上並顯示「有尚未儲存的變更」，可「更新」或「另存新路徑」。
  - 換新目標：和以前一樣整條重排（連結的儲存路徑也維持，可選擇更新或另存）。
  - 結果上方會顯示「AI 判斷：延伸既有路徑（原因…）」或「換新目標，整條重排」，旁邊有一鍵「改成…重做」：用同一條起點路徑與同一段輸入、強制另一種模式（請求帶 `mode`，跳過 AI 判斷，原因顯示「使用者指定」）。
  - 安全：請求的 `current`（目標、起始學期、能力、每學期課程 id）在伺服端用 `sanitizeCurrentPath` 驗證，每個課程 id 必須是政大課程目錄中真實存在且不重複的課，學期格式要正確，文字會清理並限制長度，不合格回 400（`CURRENT_PATH_INVALID`）；送進提示詞的課名一律由伺服端依目錄重建。`mode`、`modeReason` 與驗證過的 `current` 都放進第一步簽章 token，第二步只信任 token 裡的內容，前端無法改成別的模式或別的課程。
- 儲存與管理：學習路徑頁最上方有一張獨立的「儲存的學習路徑」卡片：列出已儲存的路徑（每條有「載入」，目前載入的會標示），並有目前路徑的儲存狀態與動作。登入後按「儲存」會把目前的路徑（包含手動排序、換掉的課、學期數與學分上限）存進 `ai_learning_paths`，名稱預設是「目標 · 日期」，也可以先自己命名；已儲存的路徑有改動時（包含延伸之後）顯示「有尚未儲存的變更」，可「更新」原本那條或「另存新路徑」。未登入時顯示「尚未儲存」並提示登入。localStorage（`course-compass-ai-learning-path`）只當作尚未儲存的草稿，會記住它對應的已儲存路徑。每位使用者最多 30 條，單條結果上限 400,000 字元。管理在 `/profile#paths`（見下方）；「開啟」會連到 `/?view=map&path=<id>`，把儲存的路徑載入學習路徑頁，若目前有未儲存的內容會先詢問。API：`/api/learning-path/saved`（伺服端用 `lib/ai-learning-path-saved.ts` 驗證並只保留已知欄位，每個查詢都限定在目前登入的使用者）。
- 手動調整：用卡片左邊的把手拖曳（@dnd-kit，支援滑鼠、觸控、鍵盤：空白鍵拿起、方向鍵移動、空白鍵放下），可以調整學期內順序、換學期、移進移出延伸選修。調整後會即時檢查並顯示不阻擋的提醒：先修課排在同一學期或之後、學期學分超過上限、課排在通常不開的學期。手動調整與改選的課存在 localStorage；改學期數、學分上限或重新產生時會先詢問，因為會捨棄手動調整；「重設為 AI 排序」可以還原。排序與提醒的純函式在 `lib/ai-learning-path-layout.ts`，替換邏輯在 `lib/ai-learning-path-alternatives.ts`。
- 測試：`tests/ai-learning-path.test.mjs`、`tests/ai-learning-path-layout.test.mjs`、`tests/ai-learning-path-alternatives.test.mjs`、`tests/ai-learning-path-groups.test.mjs`、`tests/ai-learning-path-profile.test.mjs`、`tests/ai-learning-path-questions.test.mjs`、`tests/ai-learning-path-saved.test.mjs`、`tests/ai-learning-path-extend.test.mjs`、`tests/saved-paths-api.test.mjs`（需要執行中的伺服器與兩個帳號，環境變數 SAVED_PATHS_API_BASE、SAVED_PATHS_USER_A、SAVED_PATHS_USER_B 為 email:password，沒設定就略過）（驗證、檢索、排課、拖曳移動與提醒、分組與替換、禁選名單、程度、針對目標的問題驗證與套用、token 簽章；延伸模式的模式判斷驗證、目前路徑驗證、鎖定課程不動／容量／排不下的排課，以及 token 涵蓋模式與目前路徑）。
- 已知限制：課程目錄以 115-1 有開的課為主，只在下學期開的課大多不在目錄中，所以下學期能排的課較少。結果存在 `ai_learning_paths`（見下一條）。

### 本校與外校課程（政大／清大）

- 本校：政大（NCCU，預設）或清大（NTHU）。登入者存在 D1 `password_users.home_school`（migration `0007_home_school.sql`，既有帳號自動是 NCCU），在 `/profile` 的帳號資訊分頁設定；未登入者存在 localStorage（`course-compass-home-school`），可在學習路徑表單的「本校」下拉選單修改，登入者在該處修改也會同步存回帳號。純函式在 `lib/home-school.ts`。
- 「納入外校課程」（學習路徑表單的勾選，預設關閉）：
  - 關閉：候選課只來自本校，行為與以前相同。
  - 開啟：兩校課程都進候選（候選總數仍是 48），本校課程的檢索分數乘 1、外校乘 `OTHER_SCHOOL_WEIGHT`（0.5），所以條件相近時本校課優先，外校課明顯更對題才會進來；同名課兩校並存時只留本校的；同一格的相近課程以本校為主、外校放進替換清單；第二階段提示也要求功能相當時優先選本校。
  - 已修課程的禁選名單、等價課、學期推測、先修、學分上限與延伸模式都依學校分別計算（成績單匯入仍只有政大，所以只有政大課會被當成已修）。
- 紅色標籤：課程卡與替換清單中，外校課程會顯示紅色「清大」（本校是政大時）或「政大」（本校是清大時）標籤（`schoolBadge`；亮色 #9b1c1c on #fde8e8、深色 #ffdada on #4d1c22，對比 ≥ 4.5）。本校課程不標。
- Token 與儲存：本校與「納入外校課程」都放進第一步簽章 token，第二步只信任 token 內的值；儲存的路徑設定包含 `homeSchool`、`includeOtherSchool`，舊的已存路徑沒有這兩欄，一律視為只有政大。回應多了 `homeSchool`、`includeOtherSchool`，`school` 為本校。
- 清大資料限制：清大課程只有一份 115-1 的開課快照，沒有逐學期開課紀錄，所以開課學期一律視為「待確認、每學期都可排」（課程卡會註明）；清大的 `prerequisites` 是修課限制文字而非可解析的先修課，只當作 `enrollment_notes` 提供給 LLM 參考，不納入先修排序；學期名稱沿用政大的 115-1／115-2 學年學期格式推算，清大學期實際日期不同時只是近似。沒有清大的成績單匯入。
- 測試：`tests/home-school.test.mjs`（學校篩選與優先、標籤邏輯、設定驗證、token 涵蓋）。

## 個人檔案與帳號選單

- 右上角的頭像（`components/account-menu.tsx`）：已登入時點開選單，有「我的檔案、上傳成績單、我的修課紀錄、我的學習路徑、登出」，各自連到 `/profile` 的對應分頁（`#account`、`#transcripts`、`#records`、`#paths`）；未登入時是「登入 / 註冊」按鈕，開啟原本的登入視窗（`components/auth-dialog.tsx`）。選單使用 Radix 的 DropdownMenu，支援鍵盤與觸控。頭像顯示修課紀錄中領先系所的吉祥物，並列時顯示第一個，沒有可用吉祥物時顯示名字縮寫。
- `/profile`（`app/profile/page.tsx` 伺服端讀取使用者與成績單庫，`components/profile-view.tsx` 負責互動）有四個分頁：
  - 帳號資訊：顯示名稱與 Email、登出，以及「本校」設定（政大／清大，預設政大，存在 `password_users.home_school`，經 `PATCH /api/auth/settings` 儲存）。其他帳號資料仍是只讀。
  - 成績單：開啟原本的上傳視窗（JSON 優先，OCR 備援），並列出所有成績單，可設為「使用中」（`PATCH /api/transcripts/:id`）、查看分析（`/transcripts/:id`）或刪除。AI 學習路徑與課程地圖讀取的是使用中的那份。
  - 我的修課紀錄：上方是完整的成績單分析（吉祥物結果、系所修課分布、科目與對應系所），與 `/transcripts/:id` 共用 `components/transcript-result.tsx`；下方是使用中成績單依學期分組的修課紀錄，含學分、成績、狀態與每學期／總計的修習學分、實得學分、加權平均（`lib/profile-records.ts`）。舊連結 `#mascot` 會開啟這個分頁。
  - 吉祥物只看修課紀錄的系所分布，不看本系：單一系所領先時顯示它的吉祥物；多個系所並列最多時，並列系所的吉祥物圖並排顯示（`profileMascots`）。
  - 我的學習路徑（`#paths`，`components/saved-paths-panel.tsx`）：列出已儲存的 AI 學習路徑，顯示名稱、目標、學期數、課程數與更新時間；可「開啟」（到學習路徑頁載入並繼續編輯）、「重新命名」與「刪除」（會先確認）。課程地圖不再儲存，這個分頁只管理 AI 學習路徑。
  - 未登入時顯示登入提示。
- 探索的課程地圖上方原本的「管理成績單」與「分析來源」已移除；成績單的上傳與管理在個人檔案與頭像選單。首頁只留一個小連結：AI 學習路徑的「到個人檔案匯入成績」會連到 `/profile#transcripts`；原本的首頁上傳按鈕、頭像旁的登出鈕與底部的修課分布面板都移到個人檔案。

## Current limitations

- 語意推薦採中英文概念與別名規則加權檢索。索引隨課程 seed 更新，未收錄的概念使用文字比對。
- 推薦分數與精選地圖部分內容仍為原型示範值。
- 必修資料除了已核對的清大資工 113–115 級、清大電機 114–115 級及政大資科 112–113 級系定必修，另匯入 `data/nccu-undergraduate-curricula.json` 的政大各系學士班必修科目表（112–115 級）。群修、通識、學分認定及待配對課程需檢查校方科目表。
- 逐學期修課順序依可配對的先修條件推算，實際開課學期、個別資格及衝堂仍須查校方資料。清大「未修過」限制、無法配對的條件及全學年先修會提示確認。
- 清大仍有 481 門課在公開大綱索引中沒有可用的簡介文字，介面會保留校方查詢入口。
- 收藏儲存在目前瀏覽器，跨裝置同步尚未提供。
- Dcard 教師心得目前涵蓋政大部分課程，依可取得且能配對的公開來源逐步擴充。
- 正式上線前仍需加入註冊／登入 rate limit、Email 驗證及忘記密碼流程。
- 已有 `lib/` 領域邏輯與 Dcard 資料處理的單元測試，API route 與前端元件尚無自動化測試。
- 課程 bootstrap API 上線前仍需加入管理權限限制。

## Roadmap

1. 匯入並清理完整政大課程資料。
2. 建立 embedding/vector index 與真正的語意檢索。
3. 將 prerequisite、開課學期與時段衝突加入推薦模型。
4. 產生可執行的逐學期學習路徑。
5. 持久化收藏與個人偏好。
6. 補齊測試、權限保護與資料品質監控。

> 推薦相似度不等同校方正式學分抵免認定；正式等價仍需由校方或人工審核。
