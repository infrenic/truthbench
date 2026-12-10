# TruthBench results

Answer model for every system: `kimi-k3.1` (Amazon Bedrock, model-default temperature, reasoning output discarded), same prompt, context capped at 10000 characters. Scoring is deterministic against gold values (results/answers/*.jsonl has every answer).

| Category | keel-on-375b4c3 | keel-on-d1497e1 | lightrag | neo4j | neo4j-k15 |
| --- | --- | --- | --- | --- | --- |
| fact | 100% (12/12) | 100% (12/12) | 100% (12/12) | 100% (12/12) | 100% (12/12) |
| scoped | 100% (16/16) | 100% (16/16) | 100% (16/16) | 100% (16/16) | 100% (16/16) |
| stale_source | 100% (3/3) | 100% (3/3) | 67% (2/3) | 67% (2/3) | 67% (2/3) |
| temporal | 100% (4/4) | 100% (4/4) | 100% (4/4) | 100% (4/4) | 100% (4/4) |
| conflict | 100% (2/2) | 100% (2/2) | 100% (2/2) | 100% (2/2) | 100% (2/2) |
| aggregate | 100% (6/6) | 100% (6/6) | 100% (6/6) | 100% (6/6) | 100% (6/6) |
| multi_hop | 100% (10/10) | 70% (7/10) | 80% (8/10) | 10% (1/10) | 60% (6/10) |
| unanswerable | 100% (4/4) | 100% (4/4) | 100% (4/4) | 100% (4/4) | 100% (4/4) |
| update | 88% (7/8) | 75% (6/8) | 88% (7/8) | 75% (6/8) | 88% (7/8) |
| history | 100% (5/5) | 100% (5/5) | 20% (1/5) | 20% (1/5) | 20% (1/5) |
| **all** | **99% (69/70)** | **93% (65/70)** | **89% (62/70)** | **77% (54/70)** | **86% (60/70)** |
| avg context chars | 3227 | 3245 | 10000 | 2355 | 4929 |
| retrieval p50 / p95 ms | 523 / 589 | 523 / 590 | 2080 / 2681 | 54 / 104 | 47 / 93 |
| ingest v1 (s, LLM calls) | 1448 s, 212 | 1443 s, 207 | 925 s, 421 | 567 s, 394 | — |
| update v2 (s, LLM calls) | 82 s, 8 | 83 s, 8 | 117 s, 17 | 31 s, 10 | — |
