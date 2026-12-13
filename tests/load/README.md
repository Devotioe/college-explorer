# 壓力與行為測試（只對本機建置執行）

這些腳本不需要額外套件，只對本機 `npm run start`（預設 http://127.0.0.1:8787）執行，不要指向線上網址。

```bash
npm run build
npm run db:migrate:local                               # 建立資料表並寫入課程目錄
npm run start -- --port 8787
node tests/load/load.mjs <情境> [併發數=10] [秒數=10]   # 例：node tests/load/load.mjs semantic 50 10
node tests/load/standard.mjs                           # 政大選課高峰標準：逐個端點用固定到達率測試（見下方）
node tests/load/standard.mjs --combined               # 所有端點同時跑高峰流量
node tests/load/checks.mjs                            # 併發與異常輸入檢查（會拿掉部分本機課程，最後重新套用課程 migration）
node tests/load/make-incomplete.mjs [--restore]        # 讓本機課程目錄不完整／重新套用課程 migration 還原
bash tests/load/repro.sh                              # 報告中 3 個嚴重問題的重現步驟（修正後的結果）
```

`load.mjs` 輸出每秒請求數、p50／p90／p99 延遲與狀態碼分布。情境清單在 `scenarios.mjs`。

注意：`wrangler dev` 的本機代理在約 200 併發時會出現 `Your worker restarted mid-request` 的 503，
對未讀取請求本文就回應的 POST，下一個 keep-alive 請求也會出現同樣的 503；這兩種是本機工具的現象，不代表線上行為。

## 政大選課高峰標準（standard.mjs）

假設（不是量測值，政大實際人數與使用習慣不同時請調整 `STANDARD`）：政大約 1.6 萬名學生，選課高峰的 15 分鐘內 30% 同時在用（約 4,800 人），
每人約 10 秒一個動作、5 分鐘重新整理一次頁面，合計約每秒 430 個請求。各端點的目標每秒請求數依前端實際呼叫的比例分配（見 `STANDARD`）。

通過條件（每個端點）：
- p50 ≤ 300 ms、p95 ≤ 1,000 ms；整份目錄（pageSize=500）、登入、註冊、儲存成績單放寬為 p50 ≤ 500 ms、p95 ≤ 1,500 ms
- 失敗率 ≤ 0.5%，實際達到的請求數 ≥ 目標的 95%

`--combined` 會讓所有端點同時跑，`--scale 0.3` 代表高峰的 30%。`wrangler dev` 只用一個執行緒處理所有請求，
所以合併測試在本機的上限取決於這台機器的單核效能，不代表 Cloudflare 上的上限（線上每個請求可以分散到很多個 Worker 執行個體，
共用的是 D1；如果在本機 worker 臨時加上會回報 D1 累計時間的 `/__dbstats`（正式程式碼沒有），結果會附上每個請求用掉的 D1 時間，用來估算 D1 在高峰時忙碌的比例）。
