# Baselines

Open-source systems run through the TruthBench adapter protocol ([../ADAPTERS.md](../ADAPTERS.md)). Each directory is
a self-contained `uv` project: `run.py` (settings in its docstring), `pyproject.toml`, `uv.lock`.

| dir | system | needs |
| --- | --- | --- |
| `lightrag/` | LightRAG (`mix` retrieval, context only) | `NVIDIA_API_KEY` (calls the API directly with retries) |
| `graphrag/` | Microsoft GraphRAG 3.x (index + local search context) | the proxy |
| `graphiti/` | Graphiti on FalkorDB (hybrid RRF search over facts, entities, episodes) | the proxy + FalkorDB on `127.0.0.1:6380` |
| `neo4j/` | `neo4j-graphrag` `SimpleKGPipeline` (extracted schema) + `HybridCypherRetriever` | the proxy + Neo4j 5 with APOC on `127.0.0.1:7688` |

`proxy.py` is a small OpenAI-compatible server on `127.0.0.1:8899` that every library can point at:

- `POST /v1/chat/completions` → the shared model (`TB_MODEL` at `NVIDIA_BASE_URL`), with retries and backoff,
  thinking off, `<think>` blocks stripped, and `response_format` JSON schemas turned into prompt instructions (the
  NVIDIA endpoint rejects `json_schema` for this model). The requested model name is ignored.
- `POST /v1/embeddings` → local `BAAI/bge-small-en-v1.5`.
- `GET /stats` → calls, retries, failures, tokens in/out (`?reset=1` to reset); adapters read it to fill `ingest/*.json`.
- Optional: `TB_BACKEND=bedrock` routes chat calls to a model on Amazon Bedrock instead (not used for the published runs).

Start it with `./start-proxy.sh` (uses the graphrag project's environment). Every `run.py` honours `TB_SET`
(empty = small, `large`, `blind`) and writes `../../results<-set>/contexts/<name>.jsonl` and `ingest/<name>.json`.
