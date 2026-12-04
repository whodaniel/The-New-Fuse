#!/usr/bin/env bash
# Install durable launchd job for A2A bridge pong keeper.
# Runs node directly (no tnf-launchd-guard): under host load the guard backs
# off with exit 0, which would recreate the live-agent A2A BLOCK this job exists to prevent.
set -euo pipefail

REPO_ROOT="${TNF_REPO_ROOT:-/Users/danielgoldberg/Desktop/A1-Inter-LLM-Com/TNF/The-New-Fuse}"
NODE_BIN="${NODE_BIN:-}"
if [[ -z "$NODE_BIN" ]]; then
  if [[ -x /Users/danielgoldberg/.local/bin/node ]]; then
    NODE_BIN=/Users/danielgoldberg/.local/bin/node
  elif [[ -x /Users/danielgoldberg/.hermes/node/bin/node ]]; then
    NODE_BIN=/Users/danielgoldberg/.hermes/node/bin/node
  else
    NODE_BIN="$(command -v node)"
  fi
fi

TNF_HOME="${HOME}/.tnf"
LOG_DIR="${TNF_HOME}/logs"
LAUNCH_AGENTS_DIR="${HOME}/Library/LaunchAgents"
LABEL="com.tnf.a2a-pong-keeper"
PLIST_PATH="${LAUNCH_AGENTS_DIR}/${LABEL}.plist"
SCRIPT="${REPO_ROOT}/scripts/runtime/a2a-pong-keeper.cjs"

mkdir -p "$TNF_HOME" "$LOG_DIR" "$LAUNCH_AGENTS_DIR"

if [[ ! -f "$SCRIPT" ]]; then
  echo "missing pong keeper script: $SCRIPT" >&2
  exit 1
fi

pkill -f 'a2a-pong-keeper' 2>/dev/null || true

cat > "$PLIST_PATH" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>${LABEL}</string>
  <key>ProgramArguments</key>
  <array>
    <string>${NODE_BIN}</string>
    <string>${SCRIPT}</string>
  </array>
  <key>EnvironmentVariables</key>
  <dict>
    <key>PATH</key>
    <string>/Users/danielgoldberg/.local/bin:/Users/danielgoldberg/.hermes/node/bin:/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin</string>
    <key>RELAY_URL</key>
    <string>ws://127.0.0.1:3007/ws</string>
    <key>TNF_FEDERATION_CHANNEL</key>
    <string>fuse-activity-log</string>
    <key>TNF_A2A_PONG_AGENT_ID</key>
    <string>a2a-pong-keeper</string>
    <key>HOME</key>
    <string>${HOME}</string>
  </dict>
  <key>WorkingDirectory</key>
  <string>${REPO_ROOT}</string>
  <key>RunAtLoad</key>
  <true/>
  <key>KeepAlive</key>
  <true/>
  <key>ThrottleInterval</key>
  <integer>10</integer>
  <key>ProcessType</key>
  <string>Background</string>
  <key>Nice</key>
  <integer>5</integer>
  <key>StandardOutPath</key>
  <string>${LOG_DIR}/a2a-pong-keeper.stdout.log</string>
  <key>StandardErrorPath</key>
  <string>${LOG_DIR}/a2a-pong-keeper.stderr.log</string>
</dict>
</plist>
PLIST

launchctl bootout "gui/$(id -u)/${LABEL}" 2>/dev/null || true
launchctl bootstrap "gui/$(id -u)" "$PLIST_PATH"
launchctl enable "gui/$(id -u)/${LABEL}" 2>/dev/null || true
launchctl kickstart -k "gui/$(id -u)/${LABEL}" 2>/dev/null || launchctl kickstart "gui/$(id -u)/${LABEL}"

echo "installed ${LABEL} (direct node, no resource-guard wrapper)"
echo "plist: ${PLIST_PATH}"
echo "logs:  ${LOG_DIR}/a2a-pong-keeper.{stdout,stderr}.log"
