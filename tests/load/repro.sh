#!/usr/bin/env bash
# Reproduces the three severe issues from the late-stage test report against a LOCAL build.
# Prerequisites: npm run build, migrations applied (README「本機 D1 初始化」), and
#   npm run start -- --port 8787
# running in another terminal. Never point BASE at a live deployment: issue 1 and 2 delete data.
# Needs: bash, curl, node. Usage: bash tests/load/repro.sh [baseUrl]
set -u
BASE="${1:-http://127.0.0.1:8787}"
HERE="$(cd "$(dirname "$0")" && pwd)"

total() { curl -s "$BASE/api/courses?pageSize=1" | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>console.log(JSON.parse(s).pagination.total))'; }
nccu() { curl -s "$BASE/api/courses?pageSize=1&school=NCCU" | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>console.log(JSON.parse(s).pagination.total))'; }
import_all() {
  local c=0
  while :; do
    c=$(curl -s -X POST -H 'content-type: application/json' -d "{\"cursor\":$c}" "$BASE/api/courses/bootstrap" \
      | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{const j=JSON.parse(s);console.log(j.done?"done":j.cursor)})')
    [ "$c" = done ] && break
  done
}

echo "== 準備：確認本機課程完整 =="
import_all
echo "GET /api/courses/bootstrap -> $(curl -s "$BASE/api/courses/bootstrap")"
echo "課程總數 $(total)，其中政大 $(nccu)"

echo
echo "== 問題 2：不用登入就能清掉政大課程 =="
echo "\$ curl -X POST $BASE/api/courses/bootstrap -d '{\"cursor\":0}'   # 沒有 cookie、沒有任何登入資訊"
curl -s -o /tmp/repro-wipe.json -w "HTTP %{http_code}\n" -X POST -H 'content-type: application/json' -d '{"cursor":0}' "$BASE/api/courses/bootstrap"
echo "回應：$(cat /tmp/repro-wipe.json)"
echo "之後課程總數 $(total)，其中政大 $(nccu)"
echo "GET /api/courses/bootstrap -> $(curl -s "$BASE/api/courses/bootstrap")"
echo "（清掉的資料要等有人跑完整個匯入才會回來）"
import_all
echo "重新匯入後課程總數 $(total)"

echo
echo "== 問題 1：多人在課程資料不完整時同時開首頁 =="
echo "\$ node tests/load/bootstrap-herd.mjs 30 5   # 30 位訪客在 5 秒內陸續開首頁，每位跑 hooks/use-course-catalog.ts 的匯入迴圈"
node "$HERE/bootstrap-herd.mjs" 30 5 "$BASE"
echo "欄位：visitorsFailed=拿到錯誤、畫面會顯示「課程匯入失敗」的訪客數；catalogueWipesSeen=每 0.2 秒取樣時看到課程數突然下降的次數；"
echo "      bootstrapPosts=總匯入請求數（一個人匯入只要 33 次）；minTotalSeen=過程中看到的最少課程數"
import_all
echo "結束後課程總數 $(total)"

echo
echo "== 問題 3：AI 學習路徑不用登入就會走到呼叫 OpenAI 的步驟 =="
echo "\$ curl -X POST $BASE/api/learning-path/ai -d '{\"goal\":\"我想做 APP\"}'   # 沒有 cookie"
curl -s -w "\nHTTP %{http_code}\n" -X POST -H 'content-type: application/json' -d '{"goal":"我想做 APP"}' "$BASE/api/learning-path/ai"
echo "對照組：需要登入的 OCR 路由"
curl -s -w "\nHTTP %{http_code}\n" -X POST -H 'content-type: application/json' -d '{}' "$BASE/api/ocr/transcript"
echo "說明：本機沒有 OPENAI_API_KEY，所以停在 503 AI_NOT_CONFIGURED；它沒有先回 401，代表路由不檢查登入。"
echo "有金鑰時會接著呼叫 OpenAI 兩次（見報告引用的程式行號），這部分沒有實際呼叫。"
