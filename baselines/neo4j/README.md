# Neo4j GraphRAG baseline

```bash
docker run -d --name tb-neo4j -p 127.0.0.1:7688:7687 -e NEO4J_AUTH=neo4j/truthbench123 -e 'NEO4J_PLUGINS=["apoc"]' neo4j:5
../start-proxy.sh
TB_SET=large uv run python run.py
```

The container is a local throwaway; `TB_NEO4J_URI` and `TB_NEO4J_PASSWORD` override the defaults.

- Index: the official `neo4j-graphrag` `SimpleKGPipeline` with `schema="EXTRACTED"` (the model proposes node and
  relationship types per document), entity resolution on, lexical graph kept, `FixedSizeSplitter(1500, 150)`, chunk
  embeddings from the proxy (`bge-small-en-v1.5`, 384 dims). A document whose extraction fails is retried 3 times and
  then counted in `failedDocs`.
- Retrieval: `HybridCypherRetriever` (vector + full text over chunks, `top_k=6`) with a graph-expansion query that
  returns each chunk's text plus up to 25 relationships of the entities extracted from it.
- `neo4j-k15`: the same index and retriever with `top_k=15` (more passages per question). It is written in the same
  run, has no indexing cost of its own, and is reported as a separate system.
- Update path (v2): the edited document's `Document` and `Chunk` nodes are deleted, orphaned entities removed, and
  the new text is run through the pipeline (the pipeline has no incremental mode).
