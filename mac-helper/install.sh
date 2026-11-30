#!/bin/bash
# Installs the Mass Ordinaries Mac helper so it starts at login and keeps running.
set -e
HERE="$(cd "$(dirname "$0")" && pwd)"
DEST="$HOME/.mass-ordinaries"
NODE="$(command -v node || true)"
if [ -z "$NODE" ]; then echo "Node.js is needed. Install it from https://nodejs.org (LTS), then run this again."; exit 1; fi
mkdir -p "$DEST"
cp "$HERE/helper.js" "$HERE/package.json" "$DEST/"
if [ -f "$HERE/service-account.json" ]; then cp "$HERE/service-account.json" "$DEST/"; chmod 600 "$DEST/service-account.json"; fi
if [ ! -f "$DEST/service-account.json" ]; then echo "Put service-account.json (from Firebase > Project settings > Service accounts) in $DEST, then run this again."; exit 1; fi
cd "$DEST" && npm install --omit=dev --no-audit --no-fund
PLIST="$HOME/Library/LaunchAgents/com.massordinaries.helper.plist"
mkdir -p "$HOME/Library/LaunchAgents"
cat > "$PLIST" <<PL
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>com.massordinaries.helper</string>
  <key>ProgramArguments</key><array><string>$NODE</string><string>$DEST/helper.js</string></array>
  <key>WorkingDirectory</key><string>$DEST</string>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>ThrottleInterval</key><integer>60</integer>
  <key>StandardOutPath</key><string>$DEST/helper.log</string>
  <key>StandardErrorPath</key><string>$DEST/helper.log</string>
</dict></plist>
PL
launchctl unload "$PLIST" 2>/dev/null || true
launchctl load "$PLIST"
echo "Installed. Log: $DEST/helper.log"
echo "If the log says 'Operation not permitted', allow $NODE in System Settings > Privacy & Security > Full Disk Access (or Files and Folders > Documents), then run: launchctl kickstart -k gui/\$(id -u)/com.massordinaries.helper"
