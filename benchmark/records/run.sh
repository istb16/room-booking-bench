#!/bin/bash
# usage: run.sh <task> <prompt-file> [resume-session-id]
# Runs the orchestrator (Claude Code) on one task's work copy, the same way as the earlier measurements.
set -u
R=/c/Projects/room-booking-bench-runs
t=$1; p=$2; cd $R/$t
export DEV_ORCHESTRA_HOME=$R/home
if [ -n "${3:-}" ]; then r="--resume $3"; else r=""; fi
stamp=$(date +%H%M%S)
echo "$t start $(date -Iseconds) prompt=$(basename $p) resume=${3:-none}" >> $R/logs/times.txt
start=$(date +%s)
claude -p "$(cat $p)" $r --output-format stream-json --verbose --permission-mode acceptEdits --allowedTools Bash Read Edit Write Glob Grep > $R/logs/out-$t-$stamp.jsonl 2> $R/logs/err-$t-$stamp.txt
echo "$t end $(date -Iseconds) exit=$? elapsed=$(( $(date +%s) - start ))s out=out-$t-$stamp.jsonl" >> $R/logs/times.txt
