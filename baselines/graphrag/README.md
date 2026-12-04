# Microsoft GraphRAG baseline

```bash
../start-proxy.sh
TB_SET=large uv run python run.py
```

- Config: `project/settings.yaml` (every model call and embedding goes to the proxy on `127.0.0.1:8899`; chunking
  1200/100 tokens; claims off) and the default prompts in `project/prompts/`. `input/`, `output/`, `cache/` and
  `logs/` are recreated on each run.
- Index (v1): `graphrag index`. Retrieval: `graphrag.api.local_search` at community level 2; the context it builds
  (reports, entities, relationships, sources) is captured and handed to the shared answerer. GraphRAG's own answer is
  not used. Local search returns an empty context when its own answer call fails, so it is retried until non-empty.
- Update path (v2): `graphrag update` is run and measured first (`v2_update_command` in the ingest file), but it only
  picks up documents with new titles and ignores edits to existing ones. The edits are then applied with a full
  re-index that keeps GraphRAG's LLM cache, so unchanged chunks are not re-extracted (`v2`, `method` says so).
- `GR_REUSE_CACHE=1` re-runs with the LLM cache kept (contexts only; writes `ingest/graphrag-rerun.json`).
