#!/usr/bin/env bash
# Quiet check wrapper for AI agents: prints only failures, so a test/lint cycle costs
# a few hundred tokens instead of tens of thousands.
#
#   scripts/claude/check.sh test [vitest filter...]   # unit tests, web package
#   scripts/claude/check.sh test -p data [filter]# another package
#   scripts/claude/check.sh lint|typecheck|integration [-p pkg]
#   scripts/claude/check.sh golden                    # lint + i18n + test + integration, all pkgs
set -uo pipefail
cd "$(dirname "$0")/../.."
MODE=${1:-test}; shift || true
PKG=web
if [[ ${1:-} == -p ]]; then PKG=$2; shift 2; fi
LOG=$(mktemp)
trap 'rm -f "$LOG"' EXIT

run() { "$@" >"$LOG" 2>&1; }
summarize_vitest() {
  grep -E '^\s*(FAIL|×|❯ .*\(.*failed)|AssertionError|Expected|Received|Error:|Test Files|Tests ' "$LOG" \
    | grep -v '✓' | head -80 | grep . || tail -15 "$LOG"
}

case $MODE in
  test)
    if run npx -w "@autotrice/$PKG" vitest run --reporter=dot "$@"; then
      grep -E 'Test Files|Tests ' "$LOG"
    else summarize_vitest; exit 1; fi ;;
  integration)
    if run npx -w "@autotrice/$PKG" vitest run --config vitest.integration.config.ts --reporter=dot "$@"; then
      grep -E 'Test Files|Tests ' "$LOG"
    else summarize_vitest; exit 1; fi ;;
  lint)
    if run npm run -w "@autotrice/$PKG" lint; then echo "lint ok"
    else grep -E 'error|warning|✖' "$LOG" | head -60; exit 1; fi ;;
  typecheck)
    if run npm run -w "@autotrice/$PKG" typecheck; then echo "typecheck ok"
    else grep -E 'error TS' "$LOG" | head -60; exit 1; fi ;;
  golden)
    if run npm run golden; then echo "golden ok"; tail -5 "$LOG"
    else grep -E 'error|FAIL|×|AssertionError|Test Files|Tests |ERR!' "$LOG" | grep -v '✓' | head -80; exit 1; fi ;;
  *) echo "unknown mode: $MODE"; exit 2 ;;
esac
