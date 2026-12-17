#!/bin/bash
# 啟動本機伺服器並開啟展品（相機需要 http://localhost 才能使用）
cd "$(dirname "$0")"
PORT=${1:-8000}
( sleep 1 && open "http://localhost:$PORT/" ) &
python3 -m http.server "$PORT"
