#!/usr/bin/env bash
set -euo pipefail

echo '============================================================'
echo '  임초롱Tr. 물리 · macOS 스캔 폴더 자동채점 10초 원클릭 설치'
echo '============================================================'
echo ''

INSTALL_DIR="$HOME/.cms-sci-scan-watcher"
NODE_DIR="$INSTALL_DIR/node"
WATCHER_DST="$INSTALL_DIR/sci-scan-watcher.mjs"
SCAN_DIR="$HOME/SCAN"
PLIST_DIR="$HOME/Library/LaunchAgents"
PLIST_PATH="$PLIST_DIR/com.cms.sci.scanwatcher.plist"
LABEL='com.cms.sci.scanwatcher'

mkdir -p "$INSTALL_DIR" "$SCAN_DIR/채점완료" "$SCAN_DIR/기타" "$SCAN_DIR/확인필요" "$PLIST_DIR"
if [ -d "$SCAN_DIR/기타(스캔)" ] && [ -z "$(ls -A "$SCAN_DIR/기타(스캔)" 2>/dev/null)" ]; then rmdir "$SCAN_DIR/기타(스캔)" 2>/dev/null || true; fi

is_good_node() {
  local bin="$1"
  [ -x "$bin" ] || return 1
  local ver
  ver="$("$bin" -v 2>/dev/null || true)"
  local maj
  maj="$(echo "$ver" | sed -E 's/^v([0-9]+).*/\1/')"
  [ -n "$maj" ] && [ "$maj" -ge 18 ] 2>/dev/null
}

NODE_BIN=''
for cand in "$(command -v node 2>/dev/null || true)" "$NODE_DIR/bin/node" '/opt/homebrew/bin/node' '/usr/local/bin/node'; do
  if [ -n "$cand" ] && is_good_node "$cand"; then
    NODE_BIN="$cand"
    break
  fi
done

if [ -z "$NODE_BIN" ]; then
  echo '[1/4] Node.js가 없어 macOS 휴대용 실행 엔진을 자동 설치합니다 (약 15초)...'
  ARCH='x64'
  if [ "$(uname -m)" = 'arm64' ]; then ARCH='arm64'; fi
  LTS_VER="$(curl -fsSL https://nodejs.org/dist/index.json | grep -oE '"version":"v[0-9]+\.[0-9]+\.[0-9]+"[^}]*"lts":"[^"]+"' | head -n 1 | sed -E 's/.*"version":"(v[0-9.]+)".*/\1/' || true)"
  if [ -z "$LTS_VER" ]; then LTS_VER='v22.14.0'; fi
  TAR_URL="https://nodejs.org/dist/${LTS_VER}/node-${LTS_VER}-darwin-${ARCH}.tar.gz"
  TMP_TGZ="/tmp/cms-sci-node-${LTS_VER}.tar.gz"
  echo "      다운로드 중: $TAR_URL"
  curl -fsSL --retry 2 "$TAR_URL" -o "$TMP_TGZ"
  rm -rf "$NODE_DIR"
  mkdir -p "$NODE_DIR"
  tar -xzf "$TMP_TGZ" -C "$NODE_DIR" --strip-components=1
  rm -f "$TMP_TGZ"
  NODE_BIN="$NODE_DIR/bin/node"
  if ! is_good_node "$NODE_BIN"; then
    echo '[오류] Node.js 자동 설치 실패. https://nodejs.org 에서 설치 후 다시 시도해 주세요.'
    exit 1
  fi
  echo "      완료: $LTS_VER (darwin-$ARCH)"
else
  echo "[1/4] Node.js 확인 완료 ($("$NODE_BIN" -v))"
fi

echo '[2/4] 최신 스캔 자동감시 프로그램 다운로드 중...'
curl -fsSL --retry 2 "https://cholonglim.github.io/tools/sci-scan-watcher.mjs?t=$(date +%s)" -o "$WATCHER_DST"
echo "      저장 완료: $WATCHER_DST"

echo '[3/4] macOS 백그라운드 자동실행(LaunchAgent) 등록 중...'
launchctl bootout "gui/$(id -u)/$LABEL" 2>/dev/null || launchctl unload "$PLIST_PATH" 2>/dev/null || true
pkill -f 'sci-scan-watcher\.mjs' 2>/dev/null || true

cat > "$PLIST_PATH" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>${LABEL}</string>
  <key>ProgramArguments</key>
  <array>
    <string>${NODE_BIN}</string>
    <string>${WATCHER_DST}</string>
    <string>--dir</string>
    <string>${SCAN_DIR}</string>
    <string>--port</string>
    <string>43822</string>
    <string>--no-auto-open</string>
  </array>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>StandardOutPath</key><string>${INSTALL_DIR}/watcher.log</string>
  <key>StandardErrorPath</key><string>${INSTALL_DIR}/watcher.err.log</string>
</dict>
</plist>
EOF

launchctl bootstrap "gui/$(id -u)" "$PLIST_PATH" 2>/dev/null || launchctl load -w "$PLIST_PATH"

echo '[4/4] 로컬 브릿지 연결 확인 중 (http://127.0.0.1:43822/status)...'
OK=0
for _ in $(seq 1 16); do
  sleep 0.5
  if curl -fsS http://127.0.0.1:43822/status 2>/dev/null | grep -qE '"ok"[[:space:]]*:[[:space:]]*true'; then
    OK=1
    break
  fi
done

if [ "$OK" -eq 1 ]; then
  echo ''
  echo '============================================================'
  echo '  [설치 및 연결 완료!] macOS 스캔 자동채점이 활성화되었습니다.'
  echo "   - 감시 폴더 : $SCAN_DIR"
  echo '   - 로컬 주소 : http://127.0.0.1:43822/status'
  echo '   - Mac 재부팅 시에도 백그라운드로 자동 실행됩니다.'
  echo '============================================================'
  echo '웹 브라우저 화면이 2초 안에 초록색(온라인)으로 자동 전환됩니다.'
else
  echo '[경고] 감시 서비스는 등록되었으나 포트 응답이 지연되고 있습니다. 브라우저에서 [새로고침]을 눌러주세요.'
fi
