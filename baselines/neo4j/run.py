"""
TruthBench adapter for Neo4j GraphRAG (the official neo4j-graphrag library) with an automatic ontology.

Build: SimpleKGPipeline with schema="EXTRACTED" (the model proposes node and relationship types from each document,
then extracts entities and relationships into it), entity resolution on, the lexical graph (Document -> Chunk) kept,
chunk embeddings from the shared local BAAI/bge-small-en-v1.5. Store: Neo4j 5 (docker tb-neo4j on 127.0.0.1:7688).

Update path (the usual one for this pipeline, which has no incremental mode): an edited document's Document and Chunk
nodes are deleted, entities no chunk mentions any more are removed, and the new text is run through the pipeline.

Retrieval: HybridCypherRetriever (vector + full text over chunks) with a graph-expansion query that returns each
chunk's text plus the relationships of the entities extracted from it, the standard GraphRAG retriever pattern.
All model calls go through ../proxy.py (the shared model, retries and token counters; TB_MODEL names it).

Variant neo4j-k15: the same graph and retriever queried with top_k=15 instead of 6 (more passages, no re-indexing),
written alongside; it has no ingest file of its own because it shares this index.

Writes ../../results{-SET}/contexts/neo4j.jsonl, contexts/neo4j-k15.jsonl and ../../results{-SET}/ingest/neo4j.json.
Usage: TB_SET=large uv run python run.py
"""
import asyncio
import json
import os
import time
from pathlib import Path

import httpx
import neo4j
from neo4j_graphrag.embeddings import OpenAIEmbeddings
from neo4j_graphrag.experimental.components.text_splitters.fixed_size_splitter import FixedSizeSplitter
from neo4j_graphrag.experimental.pipeline.kg_builder import SimpleKGPipeline
from neo4j_graphrag.indexes import create_fulltext_index, create_vector_index
from neo4j_graphrag.llm import OpenAILLM
from neo4j_graphrag.retrievers import HybridCypherRetriever
from neo4j_graphrag.types import RetrieverResultItem

ROOT = Path(__file__).resolve().parents[2]
SET = f"-{os.environ['TB_SET']}" if os.environ.get("TB_SET") else ""
DATA_DIR = ROOT / f"data{SET}"
RES_DIR = ROOT / f"results{SET}"
PROXY = os.environ.get("TB_PROXY", "http://127.0.0.1:8899")
URI = os.environ.get("TB_NEO4J_URI", "bolt://127.0.0.1:7688")
AUTH = ("neo4j", os.environ.get("TB_NEO4J_PASSWORD", "truthbench123"))  # the local throwaway container from the README
CONCURRENCY = int(os.environ.get("TB_NEO4J_CONCURRENCY", "4"))
CONTEXT_CHARS = 10_000

RETRIEVAL_QUERY = """
WITH node AS chunk, score
OPTIONAL MATCH (chunk)-[:FROM_DOCUMENT]->(d:Document)
OPTIONAL MATCH (e)-[:FROM_CHUNK]->(chunk)
OPTIONAL MATCH (e)-[r]-(o)
  WHERE NOT o:Chunk AND NOT o:Document AND NOT type(r) IN ['FROM_CHUNK', 'FROM_DOCUMENT', 'NEXT_CHUNK']
WITH chunk, score, d,
  collect(DISTINCT coalesce(e.name, e.id) + ' -[' + type(r) + ']- ' + coalesce(o.name, o.id)) AS rels
RETURN chunk.text AS text, d.path AS source, rels[..25] AS rels, score
"""


def proxy_stats(reset=False):
    return httpx.get(f"{PROXY}/stats", params={"reset": 1 if reset else 0}).json()


def as_item(record) -> RetrieverResultItem:
    rels = [r for r in (record.get("rels") or []) if r]
    text = f"[passage] {record.get('source')}\n{record.get('text')}" + ("\n[graph] " + "; ".join(rels) if rels else "")
    return RetrieverResultItem(content=text, metadata={"score": record.get("score")})


def fmt(items) -> str:
    return "\n\n---\n\n".join(str(it.content) for it in items)[:CONTEXT_CHARS]


async def main():
    questions = json.loads((DATA_DIR / "questions.json").read_text())["questions"]
    driver = neo4j.GraphDatabase.driver(URI, auth=AUTH)
    driver.execute_query("MATCH (n) DETACH DELETE n")
    for idx in ("chunk_vector", "chunk_fulltext"):
        driver.execute_query(f"DROP INDEX {idx} IF EXISTS")
    llm = OpenAILLM(model_name=os.environ.get("TB_MODEL", "nemotron"), base_url=f"{PROXY}/v1", api_key="unused", model_params={"temperature": 0, "max_tokens": 8000})
    embedder = OpenAIEmbeddings(model="bge-small", base_url=f"{PROXY}/v1", api_key="unused")
    pipeline = SimpleKGPipeline(
        llm=llm,
        driver=driver,
        embedder=embedder,
        schema="EXTRACTED",
        from_file=False,
        text_splitter=FixedSizeSplitter(chunk_size=1500, chunk_overlap=150),
        perform_entity_resolution=True,
    )
    sem = asyncio.Semaphore(CONCURRENCY)
    errors = []

    async def build(path: Path):
        async with sem:
            for attempt in range(3):
                try:
                    await pipeline.run_async(text=path.read_text(), file_path=path.name)
                    return
                except Exception as e:  # a malformed model reply: try the document again
                    if attempt == 2:
                        errors.append(f"{path.name}: {e}")
                        print("FAILED", path.name, str(e)[:200], flush=True)

    def remove(name: str):
        driver.execute_query("MATCH (d:Document {path: $p}) OPTIONAL MATCH (c:Chunk)-[:FROM_DOCUMENT]->(d) DETACH DELETE c, d", p=name)
        driver.execute_query("MATCH (e) WHERE NOT e:Chunk AND NOT e:Document AND NOT (e)-[:FROM_CHUNK]->() DETACH DELETE e")

    out, out15, ingest = [], [], {}

    def contexts(phase):
        retriever = HybridCypherRetriever(driver, "chunk_vector", "chunk_fulltext", RETRIEVAL_QUERY, embedder, result_formatter=as_item)
        for q in [x for x in questions if x["phase"] == phase]:
            t0 = time.perf_counter()
            res = retriever.search(query_text=q["q"], top_k=6)
            out.append({"id": q["id"], "phase": phase, "context": fmt(res.items), "ms": round((time.perf_counter() - t0) * 1000)})
            t0 = time.perf_counter()  # TB variant: same graph, wider retrieval (no re-indexing)
            res = retriever.search(query_text=q["q"], top_k=15)
            out15.append({"id": q["id"], "phase": phase, "context": fmt(res.items), "ms": round((time.perf_counter() - t0) * 1000)})

    proxy_stats(reset=True)
    t0 = time.time()
    await asyncio.gather(*(build(p) for p in sorted((DATA_DIR / "corpus" / "v1").glob("*.md"))))
    create_vector_index(driver, "chunk_vector", label="Chunk", embedding_property="embedding", dimensions=384, similarity_fn="cosine")
    create_fulltext_index(driver, "chunk_fulltext", label="Chunk", node_properties=["text"])
    st = proxy_stats(reset=True)
    ingest["v1"] = {"ms": round((time.time() - t0) * 1000), "llmCalls": st["calls"], "tokensIn": st["tokensIn"], "tokensOut": st["tokensOut"], "failedDocs": len(errors)}
    print("v1 ingested", ingest["v1"], flush=True)
    labels = driver.execute_query("MATCH (n) WHERE NOT n:Chunk AND NOT n:Document UNWIND labels(n) AS l RETURN l, count(*) AS n ORDER BY n DESC LIMIT 15").records
    print("auto ontology (top labels):", [(r["l"], r["n"]) for r in labels], flush=True)
    contexts("v1")

    t0 = time.time()
    v2 = sorted((DATA_DIR / "corpus" / "v2").glob("*.md"))
    for p in v2:
        remove(p.name)
    await asyncio.gather(*(build(p) for p in v2))
    st = proxy_stats(reset=True)
    ingest["v2"] = {"ms": round((time.time() - t0) * 1000), "llmCalls": st["calls"], "tokensIn": st["tokensIn"], "tokensOut": st["tokensOut"], "failedDocs": len(errors)}
    print("v2 updated", ingest["v2"], flush=True)
    contexts("v2")

    (RES_DIR / "contexts").mkdir(parents=True, exist_ok=True)
    (RES_DIR / "ingest").mkdir(parents=True, exist_ok=True)
    (RES_DIR / "contexts/neo4j.jsonl").write_text("".join(json.dumps(r) + "\n" for r in out))
    (RES_DIR / "contexts/neo4j-k15.jsonl").write_text("".join(json.dumps(r) + "\n" for r in out15))
    (RES_DIR / "ingest/neo4j.json").write_text(json.dumps(ingest, indent=2))
    print("done", len(out), "contexts", "failed docs:", errors[:5], flush=True)
    driver.close()


asyncio.run(main())
