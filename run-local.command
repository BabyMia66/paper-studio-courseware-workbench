#!/bin/zsh
set -euo pipefail

APP_DIR="$(cd -- "$(dirname -- "$0")" && pwd)"
PYTHON_BIN="$(command -v python3 || true)"
if [[ -z "$PYTHON_BIN" ]]; then
  print -u2 "找不到 python3。请先安装 Python 3，再重新运行。"
  exit 1
fi

PORT=4173
APP_URL=""
while (( PORT <= 4190 )); do
  APP_URL="http://127.0.0.1:${PORT}"
  if curl -fsS --max-time 1 "${APP_URL}/api/health" >/dev/null 2>&1; then
    break
  fi

  if ! lsof -nP -iTCP:"$PORT" -sTCP:LISTEN >/dev/null 2>&1; then
    LOG_FILE="${TMPDIR:-/tmp}/paper-studio-${PORT}.log"
    nohup "$PYTHON_BIN" "$APP_DIR/server.py" --host 127.0.0.1 --port "$PORT" >"$LOG_FILE" 2>&1 </dev/null &
    READY=0
    for attempt in {1..60}; do
      if curl -fsS --max-time 1 "${APP_URL}/api/health" >/dev/null 2>&1; then
        READY=1
        break
      fi
      sleep 0.25
    done
    if (( READY == 0 )); then
      print -u2 "本地服务启动失败，日志位于：$LOG_FILE"
      exit 1
    fi
    break
  fi
  PORT=$((PORT + 1))
done

if (( PORT > 4190 )); then
  print -u2 "4173–4190 端口都不可用，请先关闭占用端口的程序后重试。"
  exit 1
fi

print "纸间已在本机运行：$APP_URL"
open "$APP_URL/"
