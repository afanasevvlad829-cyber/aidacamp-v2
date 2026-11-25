#!/usr/bin/env bash
# guard-icons-fresh.sh — fails if src/styles/icons.css is out of sync with manifest
# Called by `npm run build`. Also useful as a pre-commit hook.
#
# Usage: bash scripts/guard-icons-fresh.sh

set -e
# Второй набор: icons-js-manifest.json → icons-js.css (иконки, которые публичный JS рождает строками)
JS_CSS="src/styles/icons-js.css"; JS_MANIFEST="src/data/icons-js-manifest.json"
JS_TMP=$(mktemp "${TMPDIR:-/tmp}/icons-js-fresh-XXXXXX")
node scripts/build-icons-css.mjs --manifest "$JS_MANIFEST" --out "$JS_TMP" 2>/dev/null || { echo "[guard-icons-fresh] ERROR: build-icons-css.mjs (js manifest) failed"; rm -f "$JS_TMP"; exit 1; }
if ! diff -q "$JS_CSS" "$JS_TMP" > /dev/null 2>&1; then echo "[guard-icons-fresh] ERROR: $JS_CSS is out of sync with $JS_MANIFEST — run: npm run icons"; rm -f "$JS_TMP"; exit 1; fi
rm -f "$JS_TMP"

ICONS_CSS="src/styles/icons.css"
MANIFEST="src/data/icons-manifest.json"

# Regenerate to a temp file and diff
TMPFILE=$(mktemp "${TMPDIR:-/tmp}/icons-fresh-XXXXXX")
node scripts/build-icons-css.mjs --out "$TMPFILE" 2>/dev/null || {
  echo "[guard-icons-fresh] ERROR: build-icons-css.mjs failed"
  rm -f "$TMPFILE"
  exit 1
}

if ! diff -q "$ICONS_CSS" "$TMPFILE" > /dev/null 2>&1; then
  echo "[guard-icons-fresh] ERROR: $ICONS_CSS is out of sync with $MANIFEST"
  echo "  Run: npm run icons"
  rm -f "$TMPFILE"
  exit 1
fi

rm -f "$TMPFILE"
echo "[guard-icons-fresh] OK — icons.css is in sync with manifest"
