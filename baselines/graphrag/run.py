"""
TruthBench adapter for Microsoft GraphRAG 3.x (entity graph + community reports).

All model calls go through ../proxy.py (start it first): the shared NVIDIA model with retry, and local
BAAI/bge-small-en-v1.5 embeddings. Retrieval: GraphRAG local search; its context (community reports, entities,
relationships, source text units) is captured and handed to the shared answerer (GraphRAG's own answer is not used).

v1: `graphrag index`. v2: edited documents replace their input files, then `graphrag update` (incremental).
Writes ../../results/contexts/graphrag.jsonl and ../../results/ingest/graphrag.json.

Usage: uv run python run.py
"""
import asyncio
import json
import os
import shutil
import subprocess
import sys
import time
from pathlib import Path

import httpx
import pandas as pd

ROOT = Path(__file__).resolve().parents[2]
SET = f"-{os.environ['TB_SET']}" if os.environ.get("TB_SET") else ""
DATA_DIR = ROOT / f"data{SET}"
RES_DIR = ROOT / f"results{SET}"
PROJ = Path(__file__).resolve().parent / "project"
PROXY = "http://127.0.0.1:8899"


def proxy_stats(reset=False):
    return httpx.get(f"{PROXY}/stats", params={"reset": 1 if reset else 0}).json()


def write_inputs(version):
    inp = PROJ / "input"
    inp.mkdir(exist_ok=True)
    for p in sorted((DATA_DIR / "corpus" / version).glob("*.md")):
        (inp / f"{p.stem}.txt").write_text(p.read_text())


def run(cmd):
    t0 = time.time()
    r = subprocess.run(cmd, cwd=PROJ.parent, capture_output=True, text=True)
    tail = (r.stdout + r.stderr)[-3000:]
    if r.returncode != 0:
        print(tail, file=sys.stderr)
        raise SystemExit(f"{' '.join(cmd)} failed")
    return time.time() - t0, tail


def load(out_dir: Path):
    def rd(name):
        p = out_dir / f"{name}.parquet"
        return pd.read_parquet(p) if p.exists() else None
    return {k: rd(k) for k in ("entities", "communities", "community_reports", "text_units", "relationships", "covariates")}


def as_text(ctx) -> str:
    if isinstance(ctx, str):
        return ctx
    if isinstance(ctx, dict):
        parts = []
        for name in ("reports", "entities", "relationships", "claims", "sources"):
            df = ctx.get(name)
            if isinstance(df, pd.DataFrame) and len(df):
                parts.append(f"-----{name}-----\n" + df.to_csv(sep="|", index=False))
        return "\n".join(parts)
    if isinstance(ctx, list):
        return "\n".join(as_text(x) for x in ctx)
    return str(ctx)


async def contexts(phase, questions, out_dir):
    from graphrag.api import local_search
    from graphrag.config.load_config import load_config

    config = load_config(PROJ)
    d = load(out_dir)
    rows = []
    for q in [x for x in questions if x["phase"] == phase]:
        t0 = time.perf_counter()
        text = ""
        # local_search returns an EMPTY context when its own (rate-limited) answer call fails: retry until it has one
        for attempt in range(6):
            _, ctx = await local_search(
                config=config, entities=d["entities"], communities=d["communities"], community_reports=d["community_reports"],
                text_units=d["text_units"], relationships=d["relationships"], covariates=d["covariates"],
                community_level=2, response_type="One paragraph", query=q["q"],
            )
            text = as_text(ctx)
            if text:
                break
            await asyncio.sleep(5 * 2**attempt)
        rows.append({"id": q["id"], "phase": phase, "context": text, "ms": round((time.perf_counter() - t0) * 1000)})
    return rows


def find_output():
    """The newest complete index (update writes a merged index; fall back to output/)."""
    cands = [p.parent for p in PROJ.rglob("entities.parquet") if "update_output" not in str(p) or "delta" not in str(p)]
    return max(cands, key=lambda p: (p / "entities.parquet").stat().st_mtime)


def main():
    questions = json.loads((DATA_DIR / "questions.json").read_text())["questions"]
    reuse = os.environ.get("GR_REUSE_CACHE") == "1"  # re-run with the LLM cache kept (contexts only; ingest timings stay)
    for sub in ("input", "output", "logs", "update_output") + (() if reuse else ("cache",)):
        shutil.rmtree(PROJ / sub, ignore_errors=True)
    ingest = {}
    write_inputs("v1")
    proxy_stats(reset=True)
    secs, _ = run(["uv", "run", "graphrag", "index", "--root", str(PROJ)])
    ingest["v1"] = {"ms": round(secs * 1000), **(lambda st: {"llmCalls": st["calls"], "tokensIn": st["tokensIn"], "tokensOut": st["tokensOut"]})(proxy_stats(reset=True))}
    print("v1 indexed", ingest["v1"], flush=True)
    out = asyncio.run(contexts("v1", questions, PROJ / "output"))
    proxy_stats(reset=True)

    write_inputs("v2")  # edited documents overwrite their v1 files
    # `graphrag update` only adds documents with NEW titles: edits to existing documents are ignored ("No new update
    # documents found"; get_delta_docs compares titles). Measured, then the correct path for edits is used: a full
    # re-index, which reuses GraphRAG's LLM cache for unchanged chunks.
    secs_u, tail = run(["uv", "run", "graphrag", "update", "--root", str(PROJ)])
    ingest["v2_update_command"] = {"ms": round(secs_u * 1000), **(lambda st: {"llmCalls": st["calls"], "tokensIn": st["tokensIn"], "tokensOut": st["tokensOut"]})(proxy_stats(reset=True)), "appliedEdits": "No new update documents found" not in (PROJ / "logs/indexing-engine.log").read_text()}
    shutil.rmtree(PROJ / "output", ignore_errors=True)
    secs, _ = run(["uv", "run", "graphrag", "index", "--root", str(PROJ)])
    ingest["v2"] = {"ms": round(secs * 1000), **(lambda st: {"llmCalls": st["calls"], "tokensIn": st["tokensIn"], "tokensOut": st["tokensOut"]})(proxy_stats(reset=True)), "method": "full re-index (LLM cache on)"}
    print("v2 updated", ingest, flush=True)
    out += asyncio.run(contexts("v2", questions, PROJ / "output"))

    (RES_DIR / "contexts").mkdir(parents=True, exist_ok=True)
    (RES_DIR / "ingest").mkdir(parents=True, exist_ok=True)
    (RES_DIR / "contexts/graphrag.jsonl").write_text("".join(json.dumps(r) + "\n" for r in out))
    (RES_DIR / ("ingest/graphrag-rerun.json" if reuse else "ingest/graphrag.json")).write_text(json.dumps(ingest, indent=2))
    print("done", len(out), "contexts", proxy_stats(), flush=True)


main()
