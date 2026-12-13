# 壓力與行為測試（只對本機建置執行）

這些腳本不需要額外套件，只對本機 `npm run start`（預設 http://127.0.0.1:8787）執行，不要指向線上網址。

```bash
npm run build
# 依 README「本機 D1 初始化」套用 migrations
npm run start -- --port 8787
node tests/load/load.mjs <情境> [併發數=10] [秒數=10]   # 例：node tests/load/load.mjs semantic 50 10
node tests/load/checks.mjs                            # 併發與異常輸入檢查（會拿掉部分本機課程再重新匯入）
node tests/load/bootstrap-herd.mjs 30 5               # 模擬多人同時在課程資料不完整時開首頁
node tests/load/make-incomplete.mjs                    # 讓本機課程目錄不完整，模擬 seed 更新後的狀態
bash tests/load/repro.sh                              # 重現報告的 3 個嚴重問題（會清掉再重新匯入本機課程）
```

`load.mjs` 輸出每秒請求數、p50／p90／p99 延遲與狀態碼分布。情境清單在 `scenarios.mjs`。

注意：`wrangler dev` 的本機代理在約 200 併發時會出現 `Your worker restarted mid-request` 的 503，
對未讀取請求本文就回應的 POST，下一個 keep-alive 請求也會出現同樣的 503；這兩種是本機工具的現象，不代表線上行為。
