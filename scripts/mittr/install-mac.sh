#!/bin/zsh
set -euo pipefail

repo="techflowasia/mittr-craft"
tag=""
dry_run=0

while [ $# -gt 0 ]; do
  case "$1" in
    --tag) tag="$2"; shift 2 ;;
    --dry-run) dry_run=1; shift ;;
    -h|--help)
      print "Usage: install-mac.sh [--tag v2.7.3-mittr.1.0.5] [--dry-run]"
      print "Downloads the MittrCraft dmg from the GitHub Release (latest when no tag is given),"
      print "replaces /Applications/MittrCraft.app and opens it."
      exit 0 ;;
    *) print -u2 "Unknown option: $1"; exit 2 ;;
  esac
done

if [ "$(uname -s)" != "Darwin" ] || [ "$(uname -m)" != "arm64" ]; then
  print -u2 "MittrCraft builds are for Apple Silicon Macs only."
  exit 1
fi
if ! command -v gh >/dev/null 2>&1; then
  print -u2 "Install the GitHub CLI first (brew install gh), then run: gh auth login"
  exit 1
fi
if ! gh auth status >/dev/null 2>&1; then
  print -u2 "Sign in to GitHub first: gh auth login"
  exit 1
fi

work="$(mktemp -d)"
mount=""
cleanup() {
  if [ -n "$mount" ]; then hdiutil detach "$mount" -quiet || true; fi
  rm -rf "$work"
}
trap cleanup EXIT

print "Downloading MittrCraft ${tag:-latest release} from $repo"
if [ -n "$tag" ]; then
  gh release download "$tag" --repo "$repo" --pattern 'MittrCraft-*-mac-arm64.dmg' --dir "$work"
else
  gh release download --repo "$repo" --pattern 'MittrCraft-*-mac-arm64.dmg' --dir "$work"
fi
dmg="$(ls "$work"/MittrCraft-*-mac-arm64.dmg | head -1)"
print "Downloaded $(basename "$dmg")"

mount="$work/mount"
mkdir -p "$mount"
hdiutil attach "$dmg" -nobrowse -readonly -mountpoint "$mount" -quiet
app="$mount/MittrCraft.app"
if [ ! -d "$app" ]; then
  print -u2 "The dmg does not contain MittrCraft.app"
  exit 1
fi
new_version="$(defaults read "$app/Contents/Info.plist" CFBundleShortVersionString)"
old_version="none"
if [ -d /Applications/MittrCraft.app ]; then
  old_version="$(defaults read /Applications/MittrCraft.app/Contents/Info.plist CFBundleShortVersionString 2>/dev/null || print unknown)"
fi
print "Installed: $old_version  ->  new: $new_version"

if [ "$dry_run" = 1 ]; then
  print "Dry run: nothing was changed."
  exit 0
fi

if pgrep -f "/Applications/MittrCraft.app/Contents/MacOS/" >/dev/null 2>&1; then
  print "Closing MittrCraft"
  osascript -e 'tell application "MittrCraft" to quit' >/dev/null 2>&1 || true
  for _ in {1..20}; do
    pgrep -f "/Applications/MittrCraft.app/Contents/MacOS/" >/dev/null 2>&1 || break
    sleep 1
  done
fi

if [ -d /Applications/MittrCraft.app ]; then
  backup="/Applications/MittrCraft-before-$new_version-$(date +%Y%m%d-%H%M%S).app"
  mv /Applications/MittrCraft.app "$backup"
  print "Previous app kept at $backup"
fi
ditto "$app" /Applications/MittrCraft.app
print "Installed MittrCraft $new_version"
open /Applications/MittrCraft.app
