#!/usr/bin/env bash
# Reproduces the three severe issues from the late-stage test report against a LOCAL build.
# Prerequisites: npm run build, npm run db:migrate:local, and
#   npm run start -- --port 8787
# running in another terminal. Never point BASE at a live deployment: the issue 1 step deletes local data.
# Needs: bash, curl, node. Usage: bash tests/load/repro.sh [baseUrl]
set -u
BASE="${1:-http://127.0.0.1:8787}"
HERE="$(cd "$(dirname "$0")" && pwd)"

# Counts come from the local D1 itself (catalogue API responses are cached until the next migration).
total() { node --input-type=module -e "import { localCourseTotal } from '$HERE/make-incomplete.mjs'; console.log(localCourseTotal());" 2>/dev/null; }
nccu() { node --input-type=module -e "import { localCourseTotal } from '$HERE/make-incomplete.mjs'; console.log(localCourseTotal('NCCU'));" 2>/dev/null; }

echo "== 準備：確認本機課程完整 =="
echo "GET /api/courses/bootstrap -> $(curl -s "$BASE/api/courses/bootstrap")"
echo "課程總數 $(total)，其中政大 $(nccu)"

echo
echo "== 問題 2：不用登入就能清掉政大課程（已修正：課程改在部署時匯入，訪客不能寫入）=="
echo "\$ curl -X POST $BASE/api/courses/bootstrap -d '{\"cursor\":0}'   # 沒有 cookie、沒有任何登入資訊"
curl -s -o /dev/null -w "HTTP %{http_code}\n" -X POST -H 'content-type: application/json' -d '{"cursor":0}' "$BASE/api/courses/bootstrap"
echo "之後課程總數 $(total)，其中政大 $(nccu)"

echo
echo "== 問題 1：多人在課程資料不完整時同時開首頁（已修正：首頁只讀）=="
node "$HERE/make-incomplete.mjs"
echo "課程資料不完整時總數 $(total)"
for i in $(seq 1 30); do curl -s -o /dev/null "$BASE/api/courses/bootstrap" & done; wait
echo "30 次開首頁的狀態查詢後總數 $(total)（不變），狀態 $(curl -s "$BASE/api/courses/bootstrap")"
node "$HERE/make-incomplete.mjs" --restore
echo "重新套用課程資料 migration（等於重新部署）後總數 $(total)"

echo "== 問題 3：AI 學習路徑不用登入就會走到呼叫 OpenAI 的步驟 =="
echo "\$ curl -X POST $BASE/api/learning-path/ai -d '{\"goal\":\"我想做 APP\"}'   # 沒有 cookie"
curl -s -w "\nHTTP %{http_code}\n" -X POST -H 'content-type: application/json' -d '{"goal":"我想做 APP"}' "$BASE/api/learning-path/ai"
echo "對照組：需要登入的 OCR 路由"
curl -s -w "\nHTTP %{http_code}\n" -X POST -H 'content-type: application/json' -d '{}' "$BASE/api/ocr/transcript"
echo "說明：本機沒有 OPENAI_API_KEY，所以停在 503 AI_NOT_CONFIGURED；它沒有先回 401，代表路由不檢查登入。"
echo "有金鑰時會接著呼叫 OpenAI 兩次（見報告引用的程式行號），這部分沒有實際呼叫。"
