"""
TruthBench adapter for Graphiti (Zep's temporal knowledge graph: facts as edges with valid_at / invalid_at).

All model calls go through ../proxy.py (the shared NVIDIA model with retry; local BAAI/bge-small-en-v1.5
embeddings). Graph store: FalkorDB (docker tb-falkordb on 127.0.0.1:6380).

Each document is one episode. Graphiti's update path is its own: an edited document is added as a new episode and
Graphiti invalidates the facts it contradicts. Reference times are the most favourable for Graphiti's temporal
model: v1 episodes on 2026-06-15, v2 edits on 2026-12-01 (the other systems get no dates).

Retrieval: search_ with COMBINED_HYBRID_SEARCH_RRF (facts with validity, entities, episodes), formatted as context.
Writes ../../results/contexts/graphiti.jsonl and ../../results/ingest/graphiti.json.

Usage: uv run python run.py
"""
import asyncio
import json
import os
import time
from datetime import datetime, timezone
from pathlib import Path

os.environ.setdefault("EMBEDDING_DIM", "384")
os.environ["GRAPHITI_TELEMETRY_ENABLED"] = "false"  # no PostHog events from benchmark runs

import httpx
from graphiti_core import Graphiti
from graphiti_core.cross_encoder.openai_reranker_client import OpenAIRerankerClient
from graphiti_core.driver.falkordb_driver import FalkorDriver
from graphiti_core.embedder.openai import OpenAIEmbedder, OpenAIEmbedderConfig
from graphiti_core.llm_client.config import LLMConfig
from graphiti_core.llm_client.openai_generic_client import OpenAIGenericClient
from graphiti_core.nodes import EpisodeType
from graphiti_core.search.search_config_recipes import COMBINED_HYBRID_SEARCH_RRF

ROOT = Path(__file__).resolve().parents[2]
SET = f"-{os.environ['TB_SET']}" if os.environ.get("TB_SET") else ""
DATA_DIR = ROOT / f"data{SET}"
RES_DIR = ROOT / f"results{SET}"
PROXY = "http://127.0.0.1:8899"
V1_TIME = datetime(2026, 6, 15, tzinfo=timezone.utc)
V2_TIME = datetime(2026, 12, 1, tzinfo=timezone.utc)


def proxy_stats(reset=False):
    return httpx.get(f"{PROXY}/stats", params={"reset": 1 if reset else 0}).json()


def fmt_date(d):
    return d.date().isoformat() if d else None


def context(res) -> str:
    lines = []
    for e in res.edges[:15]:
        when = [f"valid from {fmt_date(e.valid_at)}" if e.valid_at else None, f"invalid since {fmt_date(e.invalid_at)}" if e.invalid_at else None]
        when = "; ".join(x for x in when if x)
        lines.append(f"[fact] {e.fact}" + (f" ({when})" if when else ""))
    for n in res.nodes[:6]:
        if n.summary:
            lines.append(f"[entity] {n.name}: {n.summary}")
    for ep in res.episodes[:3]:
        lines.append(f"[episode] {ep.name}\n{(ep.content or '')[:1500]}")
    return "\n".join(lines)


async def main():
    questions = json.loads((DATA_DIR / "questions.json").read_text())["questions"]
    driver = FalkorDriver(host="127.0.0.1", port=6380, database="truthbench")
    llm = OpenAIGenericClient(config=LLMConfig(api_key="unused", base_url=f"{PROXY}/v1", model="nemotron", small_model="nemotron", max_tokens=8000))
    embedder = OpenAIEmbedder(config=OpenAIEmbedderConfig(api_key="unused", base_url=f"{PROXY}/v1", embedding_model="bge-small", embedding_dim=384))
    reranker = OpenAIRerankerClient(config=LLMConfig(api_key="unused", base_url=f"{PROXY}/v1", model="nemotron"))
    g = Graphiti(graph_driver=driver, llm_client=llm, embedder=embedder, cross_encoder=reranker, max_coroutines=4)
    await driver.execute_query("MATCH (n) DETACH DELETE n")
    await g.build_indices_and_constraints()
    out, ingest = [], {}

    async def add(version, when):
        for p in sorted((DATA_DIR / "corpus" / version).glob("*.md")):
            await g.add_episode(name=p.stem, episode_body=p.read_text(), source=EpisodeType.text, source_description=f"Lumora document {p.stem}.md", reference_time=when, group_id="lumora")

    async def contexts(phase):
        for q in [x for x in questions if x["phase"] == phase]:
            t0 = time.perf_counter()
            res = await g.search_(q["q"], config=COMBINED_HYBRID_SEARCH_RRF, group_ids=["lumora"])
            out.append({"id": q["id"], "phase": phase, "context": context(res), "ms": round((time.perf_counter() - t0) * 1000)})

    proxy_stats(reset=True)
    t0 = time.time()
    await add("v1", V1_TIME)
    ingest["v1"] = {"ms": round((time.time() - t0) * 1000), **(lambda st: {"llmCalls": st["calls"], "tokensIn": st["tokensIn"], "tokensOut": st["tokensOut"]})(proxy_stats(reset=True))}
    print("v1 ingested", ingest["v1"], flush=True)
    await contexts("v1")
    proxy_stats(reset=True)
    t0 = time.time()
    await add("v2", V2_TIME)
    ingest["v2"] = {"ms": round((time.time() - t0) * 1000), **(lambda st: {"llmCalls": st["calls"], "tokensIn": st["tokensIn"], "tokensOut": st["tokensOut"]})(proxy_stats(reset=True))}
    print("v2 updated", ingest["v2"], flush=True)
    await contexts("v2")

    (RES_DIR / "contexts").mkdir(parents=True, exist_ok=True)
    (RES_DIR / "ingest").mkdir(parents=True, exist_ok=True)
    (RES_DIR / "contexts/graphiti.jsonl").write_text("".join(json.dumps(r) + "\n" for r in out))
    (RES_DIR / "ingest/graphiti.json").write_text(json.dumps(ingest, indent=2))
    print("done", len(out), "contexts", flush=True)
    await g.close()


asyncio.run(main())
