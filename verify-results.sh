#!/usr/bin/env bash
# Fairness gate before reporting: no system may lose points to infrastructure.
# Re-asks every ERROR answer (up to 4 rounds), then prints per set and system: questions, empty contexts, remaining
# ERROR answers. Exits 1 if any ERROR is left. Uses the same NVIDIA_BASE_URL / TB_MODEL as answer.ts.
# The *-kimi sets were answered with Kimi K3.1 on Amazon Bedrock: they are checked but never re-asked here, because
# re-asking with the default model would mix two answer models in one set.
cd "$(dirname "$0")"
errs() { cat results${1:+-$1}/answers/*.jsonl 2>/dev/null | grep -c '"answer":"ERROR'; }
status=0
for SET in "" large blind blind-kimi blind44-kimi; do
  [ -d "results${SET:+-$SET}/contexts" ] || continue
  export TB_SET=$SET
  for round in 1 2 3 4; do
    case $SET in *-kimi) break ;; esac
    [ "$(errs $SET)" = 0 ] && break
    echo "[${SET:-small}] round $round: re-asking $(errs $SET) ERROR answers"
    TB_RESCORE=1 node answer.ts > /dev/null || true
  done
  echo "== ${SET:-small}"
  python3 - "$SET" <<'PY'
import json, sys, glob, os
d = "results" + (f"-{sys.argv[1]}" if sys.argv[1] else "")
for f in sorted(glob.glob(f"{d}/contexts/*.jsonl")):
    s = os.path.basename(f)[:-6]
    ctx = [json.loads(l) for l in open(f) if l.strip()]
    a = f"{d}/answers/{s}.jsonl"
    ans = [json.loads(l) for l in open(a) if l.strip()] if os.path.exists(a) else []
    print(f"  {s:14} questions {len(ctx):3}  empty contexts {sum(1 for r in ctx if not r['context'].strip()):2}  "
          f"answers {len(ans):3}  ERROR answers {sum(1 for r in ans if str(r.get('answer', '')).startswith('ERROR')):2}")
PY
  [ "$(errs $SET)" = 0 ] || status=1
done
exit $status
