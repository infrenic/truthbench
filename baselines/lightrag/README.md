# LightRAG baseline

```bash
export NVIDIA_API_KEY=...
TB_SET=large uv run python run.py
```

- Index: `LightRAG` defaults (entity and relation extraction with the shared model, `NVIDIA_CONCURRENCY` parallel calls),
  local `BAAI/bge-small-en-v1.5` embeddings (384 dims). Working directory `work/` is wiped at start.
- Retrieval: `aquery(q, QueryParam(mode="mix", only_need_context=True))`: knowledge graph + chunks, context only.
- Update path (v2): `adelete_by_doc_id` then `ainsert` for each edited document.
- Calls the model API directly (no proxy), with the same retry policy as `llm.ts`. Set `NVIDIA_BASE_URL` to point it
  elsewhere (e.g. the proxy, to share one rate limit).
