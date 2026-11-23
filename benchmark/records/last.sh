#!/bin/bash
# Prints the time line and the result text of the newest run of a task (UTF-8).
R=/c/Projects/room-booking-bench-runs; t=$1
tail -1 $R/logs/times.txt
f=$(ls -t $R/logs/out-$t-*.jsonl | head -1)
PYTHONIOENCODING=utf-8 python - "$f" <<'PY'
import json,sys
lines=[json.loads(l) for l in open(sys.argv[1],encoding='utf-8') if l.strip()]
r=[l for l in lines if l.get('type')=='result'][-1]
print('<!--', {k:r.get(k) for k in ['is_error','num_turns','total_cost_usd']}, '-->')
print(r.get('result') or '')
PY
