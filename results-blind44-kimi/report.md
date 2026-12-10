# TruthBench results

Answer model for every system: `kimi-k3.1` (Amazon Bedrock, model-default temperature, reasoning output discarded), same prompt, context capped at 10000 characters. Scoring is deterministic against gold values (results/answers/*.jsonl has every answer).

| Category | keel-on-5d4d2fe |
| --- | --- |
| fact | 100% (12/12) |
| scoped | 100% (16/16) |
| stale_source | 100% (3/3) |
| temporal | 100% (4/4) |
| conflict | 100% (2/2) |
| aggregate | 100% (6/6) |
| multi_hop | 100% (10/10) |
| unanswerable | 100% (4/4) |
| update | 100% (8/8) |
| history | 100% (5/5) |
| **all** | **100% (70/70)** |
| avg context chars | 3331 |
| retrieval p50 / p95 ms | 520 / 577 |
| ingest v1 (s, LLM calls) | 1337 s, 212 |
| update v2 (s, LLM calls) | 82 s, 8 |
