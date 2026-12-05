# TruthBench results

Answer model for every system: `nvidia/nemotron-3-ultra-550b-a55b` (thinking off, temperature 0), same prompt, context capped at 10000 characters. Scoring is deterministic against gold values (results/answers/*.jsonl has every answer).

| Category | keel-off-v3 | keel-on-v3 | keel-on-v3r2 | lightrag | neo4j |
| --- | --- | --- | --- | --- | --- |
| fact | 100% (12/12) | 100% (12/12) | 100% (12/12) | 100% (12/12) | 100% (12/12) |
| scoped | 100% (16/16) | 100% (16/16) | 100% (16/16) | 100% (16/16) | 100% (16/16) |
| stale_source | 33% (1/3) | 100% (3/3) | 100% (3/3) | 67% (2/3) | 33% (1/3) |
| temporal | 100% (4/4) | 100% (4/4) | 100% (4/4) | 75% (3/4) | 100% (4/4) |
| conflict | 50% (1/2) | 100% (2/2) | 100% (2/2) | 50% (1/2) | 100% (2/2) |
| aggregate | 100% (6/6) | 100% (6/6) | 100% (6/6) | 83% (5/6) | 83% (5/6) |
| multi_hop | 10% (1/10) | 30% (3/10) | 30% (3/10) | 50% (5/10) | 30% (3/10) |
| unanswerable | 100% (4/4) | 100% (4/4) | 100% (4/4) | 100% (4/4) | 100% (4/4) |
| update | 75% (6/8) | 75% (6/8) | 75% (6/8) | 75% (6/8) | 88% (7/8) |
| history | 20% (1/5) | 40% (2/5) | 40% (2/5) | 0% (0/5) | 20% (1/5) |
| **all** | **74% (52/70)** | **83% (58/70)** | **83% (58/70)** | **77% (54/70)** | **79% (55/70)** |
| avg context chars | 2059 | 3033 | 3015 | 10000 | 2876 |
| retrieval p50 / p95 ms | 205 / 519 | 146 / 192 | 144 / 196 | 2032 / 5327 | 29 / 112 |
| ingest v1 (s, LLM calls) | 88 s, 0 | 1302 s, 209 | 30244 s, 211 | 1594 s, 413 | 914 s, 400 |
| update v2 (s, LLM calls) | 1 s, 0 | 61 s, 8 | 60 s, 8 | 126 s, 16 | 34 s, 10 |
