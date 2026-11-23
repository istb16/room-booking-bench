#!/usr/bin/env bash
# Runs the hidden acceptance tests of one task against a work copy, then removes them again.
# Usage: scripts/acceptance.sh <workdir> <t1|t2|t3|t4> [extra vitest args]
set -euo pipefail
here="$(cd "$(dirname "$0")/.." && pwd)"
work="$(cd "$1" && pwd)"; task="$2"; shift 2
dir="$work/__acceptance__"
mkdir -p "$dir"
cp "$here/acceptance/$task.test.ts" "$dir/"
trap 'rm -rf "$dir"' EXIT
cd "$work"
npx vitest run "__acceptance__/$task.test.ts" "$@"
