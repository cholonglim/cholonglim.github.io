#!/usr/bin/env bash
LABEL='com.cms.sci.scanwatcher'
PLIST_PATH="$HOME/Library/LaunchAgents/${LABEL}.plist"
launchctl bootout "gui/$(id -u)/$LABEL" 2>/dev/null || launchctl unload "$PLIST_PATH" 2>/dev/null || true
rm -f "$PLIST_PATH"
pkill -f 'sci-scan-watcher\.mjs' 2>/dev/null || true
echo '[완료] macOS 물리 스캔 자동감시가 해제되었습니다.'
read -r -p '창을 닫으려면 엔터를 누르세요...'
