# College Explorer — Course Compass

一個以清華大學與政治大學課程為示範資料的跨校課程探索、比較與推薦地圖系統。學生可以用課名、課號或自然語言概念尋找課程，理解課程之間的主題關聯，並建立自己的跨領域學習地圖。

## Why this project

大學課程資訊通常分散在不同校系與選課系統中，學生也不一定知道該使用哪些正式課程名稱搜尋。College Explorer 希望解決以下問題：

- 將「我想做 APP」之類的學習目標延伸成相關學術領域與課程。
- 呈現基礎、進階及跨領域課程之間的關係。
- 集中探索不同學校與系所的課程資訊。
- 讓推薦結果附帶可理解的原因，而不只是一個分數。
- 保存個人推薦地圖，協助後續學習規劃。

## Current MVP

- 清大 × 政大課程探索介面
- 關鍵字搜尋與伺服器端概念推薦，附課程大綱或簡介的命中片段
- 學校、課程層級與授課語言篩選
- 課程詳情與課程關聯說明
- 兩門相容課程比較
- 互動式課程地圖，追溯兩校可解析的官方先修、比對政大修課紀錄並排出逐學期順序
- 依已收錄的系所及入學年度比對系定必修
- 瀏覽器端的課程收藏清單
- 亮色／暗色主題與響應式版面
- Cloudflare D1 課程資料與分批 bootstrap
- 使用網站 Email 帳號儲存、載入、改名及刪除學習路徑
- Email／密碼註冊、登入與安全工作階段（scrypt、相容既有 PBKDF2 帳號、HttpOnly cookie）
- 在瀏覽器直接匯入政大 `exportStudentData.json`，用同一個核對畫面確認後儲存課程
- 政大成績單 PDF／圖片 OCR、上下學期成績並排核對與保存
- 每份已確認成績單有專屬結果頁，列出科目、開課系所與修課最多系所的吉祥物，並列時會一併顯示
- 課程詳情優先顯示課程簡介與學習成效重點，可展開原文
- 政大開課班次按學期列出完整課號、教師、授課語言與時間，並可用班次課號搜尋
- 政大課程詳情依教師整理多篇 Dcard 修課心得，顯示教學、作業、評量、修課建議和原文連結
- 課程、開課班次、主題與推薦地圖的 Drizzle schema/migrations

目前課程探索資料共 4,799 門：清大 2,353 門、政大 2,446 門。清大基本課表來自校方每日更新的開放 JSON，並以 NTHUMods 公開索引補充 1,872 門可取得的課程大綱；政大資料則包含歷年代表課程、簡介、目標與大綱連結。Dcard 評價覆蓋率與配對結果見 `data/dcard/processed/quality-report.json`。

## Architecture

- Next.js 16 / React 19 / TypeScript
- Vinext + Vite
- Tailwind CSS / shadcn UI
- Cloudflare Workers + D1
- Drizzle ORM

主要 API：

- `GET /api/courses`：課程分頁、搜尋與條件篩選
- `GET /api/courses/:id`：課程詳情、簡介與學習成效重點，以及通過配對檢查的政大 Dcard 教師心得
- `GET|POST /api/courses/bootstrap`：查詢及分批匯入 seed
- `GET|POST /api/maps`：取得及建立個人推薦地圖
- `PATCH|DELETE /api/maps/:id`：改名及刪除個人推薦地圖
- `POST /api/semantic-search`：用公開課程資料中的課名、標籤、完整簡介及目標／大綱檢索，依命中概念和欄位排序並回傳來源片段
- `POST /api/auth/register|login|logout`、`GET /api/auth/me`：帳號與登入工作階段
- `POST /api/ocr/transcript`：成績單 OCR 與政大課程比對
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

地圖優先使用網站 Email 帳號的工作階段。以 ChatGPT 身分保存的舊地圖，在只使用原身分登入時仍可存取。本機可開啟以下路徑模擬舊有的 ChatGPT 登入：

```text
/signin-with-chatgpt?return_to=/
```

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

目前 TypeScript、lint 與 production build 均可成功完成。

## 本機 D1 初始化

新下載的專案先執行 `npm run build`，產生 Wrangler 使用的 `dist/server/wrangler.json`。接著在專案根目錄依順序執行下列六行，建立本機課程、帳號、地圖和成績單的資料表。這些指令可直接在 PowerShell、macOS 或 Linux 的終端機執行。

```bash
node --import ./scripts/sites-env.mjs ./node_modules/wrangler/bin/wrangler.js d1 execute DB --local --config dist/server/wrangler.json --persist-to .wrangler/state --file drizzle/0000_silly_apocalypse.sql
node --import ./scripts/sites-env.mjs ./node_modules/wrangler/bin/wrangler.js d1 execute DB --local --config dist/server/wrangler.json --persist-to .wrangler/state --file drizzle/0001_lethal_gressill.sql
node --import ./scripts/sites-env.mjs ./node_modules/wrangler/bin/wrangler.js d1 execute DB --local --config dist/server/wrangler.json --persist-to .wrangler/state --file drizzle/0002_sloppy_risque.sql
node --import ./scripts/sites-env.mjs ./node_modules/wrangler/bin/wrangler.js d1 execute DB --local --config dist/server/wrangler.json --persist-to .wrangler/state --file drizzle/0003_fearless_unicorn.sql
node --import ./scripts/sites-env.mjs ./node_modules/wrangler/bin/wrangler.js d1 execute DB --local --config dist/server/wrangler.json --persist-to .wrangler/state --file drizzle/0004_transcript_home_department.sql
node --import ./scripts/sites-env.mjs ./node_modules/wrangler/bin/wrangler.js d1 execute DB --local --config dist/server/wrangler.json --persist-to .wrangler/state --file drizzle/0005_transcript_analysis_source.sql
```

已有本機資料庫的同學，只需依順序執行尚未套用的 migration。若修改了資料表結構並需要產生新的 migration，可執行 `npm run db:generate`。[Cloudflare D1 migrations 說明](https://developers.cloudflare.com/d1/reference/migrations/)

## Current limitations

- 語意推薦採中英文概念與別名規則加權檢索。索引隨課程 seed 更新，未收錄的概念使用文字比對。
- 推薦分數與精選地圖部分內容仍為原型示範值。
- 必修資料目前涵蓋清大資工 113–115 級、清大電機 114–115 級及政大資科 112–113 級的已核對系定必修。群修、通識、學分認定及待配對課程需檢查校方科目表。
- 逐學期修課順序依可配對的先修條件推算，實際開課學期、個別資格及衝堂仍須查校方資料。清大「未修過」限制、無法配對的條件及全學年先修會提示確認。
- 清大仍有 481 門課在公開大綱索引中沒有可用的簡介文字，介面會保留校方查詢入口。
- 收藏儲存在目前瀏覽器，跨裝置同步尚未提供。
- Dcard 教師心得目前涵蓋政大部分課程，依可取得且能配對的公開來源逐步擴充。
- 正式上線前仍需加入註冊／登入 rate limit、Email 驗證及忘記密碼流程。
- 已有主題與 Dcard 評價資料測試，仍需擴充其他功能的測試。
- 課程 bootstrap API 上線前仍需加入管理權限限制。

## Roadmap

1. 匯入並清理完整政大課程資料。
2. 建立 embedding/vector index 與真正的語意檢索。
3. 將 prerequisite、開課學期與時段衝突加入推薦模型。
4. 產生可執行的逐學期學習路徑。
5. 持久化收藏與個人偏好。
6. 補齊測試、權限保護與資料品質監控。

> 推薦相似度不等同校方正式學分抵免認定；正式等價仍需由校方或人工審核。
