# Graphiti baseline

```bash
docker run -d --name tb-falkordb -p 127.0.0.1:6380:6379 falkordb/falkordb:latest
../start-proxy.sh
TB_SET=large uv run python run.py
```

- Index: each document is one Graphiti episode (`EpisodeType.text`), LLM and embedder through the proxy, telemetry
  off. Graph store: FalkorDB, database `truthbench`, wiped at start.
- Reference times favour Graphiti's temporal model: v1 episodes at 2026-06-15, v2 edits at 2026-12-01 (other systems
  get no dates).
- Update path (v2): each edited document is added as a new episode; Graphiti invalidates the facts it contradicts.
- Retrieval: `search_` with `COMBINED_HYBRID_SEARCH_RRF`; the context is up to 15 facts with their validity dates,
  6 entity summaries and 3 episodes (first 1,500 characters each).
- The episode `source_description` says "Lumora document" on every set, including blind (Nimbra); it is a label only.
