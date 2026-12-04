"""
TruthBench adapter for LightRAG (graph RAG: entity/relation extraction + graph and vector retrieval).

Same LLM as every system (NVIDIA Nemotron lightning, thinking off) with retry and backoff, and the same local
embedding model as Keel (BAAI/bge-small-en-v1.5). Retrieval mode "mix" (knowledge graph + chunks), context only;
the shared answerer turns the context into an answer.

v1: insert the corpus. v2: each edited document is deleted and re-inserted (LightRAG's update path).
Writes ../../results/contexts/lightrag.jsonl and ../../results/ingest/lightrag.json.

Usage: uv run python run.py
"""
import asyncio
import json
import os
import random
import re
import shutil
import time
from pathlib import Path

import httpx
import numpy as np
from fastembed import TextEmbedding
from lightrag import LightRAG, QueryParam
from lightrag.kg.shared_storage import initialize_pipeline_status
from lightrag.utils import EmbeddingFunc

ROOT = Path(__file__).resolve().parents[2]
SET = f"-{os.environ['TB_SET']}" if os.environ.get("TB_SET") else ""
DATA_DIR = ROOT / f"data{SET}"
RES_DIR = ROOT / f"results{SET}"
DATA = DATA_DIR
WORK = Path(__file__).resolve().parent / "work"
BASE = os.environ.get("NVIDIA_BASE_URL", "https://integrate.api.nvidia.com/v1")
MODEL = os.environ.get("TB_MODEL", "nvidia/nemotron-3.5-lightning-30b-a3b")
KEY = os.environ.get("NVIDIA_API_KEY") or (Path.home() / ".nvidia_key").read_text().strip()
CA = os.environ.get("SSL_CERT_FILE", "/etc/ssl/certs/ca-certificates.crt")
RETRY = {408, 409, 425, 429, 500, 502, 503, 504, 520, 522, 524, 529}
stats = {"calls": 0, "retries": 0}
client = httpx.AsyncClient(verify=CA, timeout=180)


async def chat(messages, max_tokens=4000):
    """NVIDIA chat completion with exponential backoff (Retry-After honored)."""
    last = None
    for attempt in range(8):
        if attempt:
            stats["retries"] += 1
        try:
            r = await client.post(
                f"{BASE}/chat/completions",
                headers={"authorization": f"Bearer {KEY}"},
                json={"model": MODEL, "messages": messages, "temperature": 0, "max_tokens": max_tokens,
                      "chat_template_kwargs": {"enable_thinking": False, "thinking": False}},
            )
            if r.status_code == 200:
                stats["calls"] += 1
                text = r.json()["choices"][0]["message"].get("content") or ""
                return re.sub(r"<think>[\s\S]*?</think>", "", text).strip()
            if r.status_code not in RETRY:
                raise RuntimeError(f"HTTP {r.status_code}: {r.text[:200]}")
            last = f"HTTP {r.status_code}"
            ra = r.headers.get("retry-after")
            wait = float(ra) if ra and ra.replace(".", "").isdigit() else min(60, 2 * 2**attempt) * (0.5 + random.random())
        except (httpx.TransportError, httpx.TimeoutException) as e:
            last = repr(e)
            wait = min(60, 2 * 2**attempt) * (0.5 + random.random())
        await asyncio.sleep(wait)
    raise RuntimeError(f"NVIDIA call failed after retries: {last}")


async def llm(prompt, system_prompt=None, history_messages=None, keyword_extraction=False, **kwargs):
    msgs = []
    if system_prompt:
        msgs.append({"role": "system", "content": system_prompt})
    msgs += history_messages or []
    msgs.append({"role": "user", "content": prompt})
    return await chat(msgs)


_embedder = TextEmbedding("BAAI/bge-small-en-v1.5")


async def embed(texts, **kwargs):
    return np.array(list(_embedder.embed(list(texts))), dtype=np.float32)


def corpus(v):
    return sorted((p.stem, p.read_text()) for p in (DATA / "corpus" / v).glob("*.md"))


async def main():
    questions = json.loads((DATA / "questions.json").read_text())["questions"]
    shutil.rmtree(WORK, ignore_errors=True)
    WORK.mkdir(parents=True)
    rag = LightRAG(
        working_dir=str(WORK),
        llm_model_func=llm,
        llm_model_max_async=int(os.environ.get("NVIDIA_CONCURRENCY", "4")),
        embedding_func=EmbeddingFunc(embedding_dim=384, max_token_size=512, func=embed),
    )
    await rag.initialize_storages()
    await initialize_pipeline_status()
    out, ingest = [], {}

    async def contexts(phase):
        for q in [x for x in questions if x["phase"] == phase]:
            t0 = time.perf_counter()
            ctx = await rag.aquery(q["q"], param=QueryParam(mode="mix", only_need_context=True))
            out.append({"id": q["id"], "phase": phase, "context": ctx if isinstance(ctx, str) else json.dumps(ctx), "ms": round((time.perf_counter() - t0) * 1000)})

    t0, c0 = time.time(), stats["calls"]
    docs = corpus("v1")
    await rag.ainsert([t for _, t in docs], ids=[k for k, _ in docs], file_paths=[f"{k}.md" for k, _ in docs])
    ingest["v1"] = {"ms": round((time.time() - t0) * 1000), "llmCalls": stats["calls"] - c0}
    print("v1 ingested", ingest["v1"], flush=True)
    await contexts("v1")

    t0, c0 = time.time(), stats["calls"]
    for k, t in corpus("v2"):
        await rag.adelete_by_doc_id(k)
        await rag.ainsert(t, ids=k, file_paths=f"{k}.md")
    ingest["v2"] = {"ms": round((time.time() - t0) * 1000), "llmCalls": stats["calls"] - c0}
    print("v2 updated", ingest["v2"], flush=True)
    await contexts("v2")

    (RES_DIR / "contexts").mkdir(parents=True, exist_ok=True)
    (RES_DIR / "ingest").mkdir(parents=True, exist_ok=True)
    (RES_DIR / "contexts/lightrag.jsonl").write_text("".join(json.dumps(r) + "\n" for r in out))
    (RES_DIR / "ingest/lightrag.json").write_text(json.dumps(ingest, indent=2))
    print("done", len(out), "contexts", stats, flush=True)
    await rag.finalize_storages()


asyncio.run(main())
