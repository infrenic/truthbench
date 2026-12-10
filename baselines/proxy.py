"""
Local OpenAI-compatible proxy for the baselines (GraphRAG, Graphiti) that cannot talk to NVIDIA's API as-is.

  POST /v1/chat/completions  -> NVIDIA (same model for every system), with:
      - retry: 408/409/425/429/5xx and network errors, exponential backoff + jitter, Retry-After honored
      - thinking off (chat_template_kwargs), <think> blocks stripped
      - response_format json_schema/json_object -> the schema is written into the system prompt and the reply is
        cut to its JSON (NVIDIA NIMs reject json_schema for this model)
      - the requested model name is ignored: every call goes to TB_MODEL
  POST /v1/embeddings        -> local BAAI/bge-small-en-v1.5 (the embedding model Keel and LightRAG use)
  GET  /stats                -> calls, retries, tokens (reset with ?reset=1)

Usage: uv run --project baselines/graphrag python baselines/proxy.py   (listens on 127.0.0.1:8899)
"""
import asyncio
import json
import os
import random
import re
import time
from pathlib import Path

import httpx
import uvicorn
from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse
from fastembed import TextEmbedding

BASE = os.environ.get("NVIDIA_BASE_URL", "https://integrate.api.nvidia.com/v1")
MODEL = os.environ.get("TB_MODEL", "nvidia/nemotron-3.5-lightning-30b-a3b")
KEY = os.environ.get("NVIDIA_API_KEY") or (Path.home() / ".nvidia_key").read_text().strip()
CA = os.environ.get("SSL_CERT_FILE", "/etc/ssl/certs/ca-certificates.crt")
CONCURRENCY = int(os.environ.get("NVIDIA_CONCURRENCY", "4"))
RETRY = {408, 409, 425, 429, 500, 502, 503, 504, 520, 522, 524, 529}
# TB_BACKEND=bedrock: every chat call goes to a model on Amazon Bedrock (Converse API) instead of NVIDIA: Claude by
# default, or e.g. TB_BEDROCK_MODEL=us.moonshotai.kimi-k3.1 (the blind-kimi runs). No temperature is sent (model
# default). For non-Anthropic models no effort is sent and maxTokens is at least TB_BEDROCK_MIN_MAX_TOKENS.
# Reasoning blocks and <think> tags are dropped, so only the final text is returned.
BACKEND = os.environ.get("TB_BACKEND", "nvidia")
BEDROCK_MODEL = os.environ.get("TB_BEDROCK_MODEL", "us.anthropic.claude-haiku-5-5")
BEDROCK_EFFORT = os.environ.get("TB_BEDROCK_EFFORT", "low")
_bedrock = None


def bedrock():
    global _bedrock
    if _bedrock is None:
        import boto3
        from botocore.config import Config
        _bedrock = boto3.client("bedrock-runtime", region_name=os.environ.get("TB_BEDROCK_REGION", "us-east-1"),
                                config=Config(retries={"max_attempts": 0}, read_timeout=300, max_pool_connections=64))
    return _bedrock


def to_converse(messages):
    """OpenAI chat messages -> Converse system + alternating user/assistant messages (consecutive same roles merged)."""
    system, out = [], []
    for m in messages:
        content = m.get("content")
        text = content if isinstance(content, str) else "\n".join(p.get("text", "") for p in (content or []) if isinstance(p, dict))
        if not text:
            continue
        if m.get("role") == "system":
            system.append({"text": text})
            continue
        role = "assistant" if m.get("role") == "assistant" else "user"
        if out and out[-1]["role"] == role:
            out[-1]["content"][0]["text"] += "\n\n" + text
        else:
            out.append({"role": role, "content": [{"text": text}]})
    if not out or out[0]["role"] != "user":
        out.insert(0, {"role": "user", "content": [{"text": "(start)"}]})
    if out[-1]["role"] == "assistant":  # no prefill on this model
        out.append({"role": "user", "content": [{"text": "Continue."}]})
    return system, out


async def bedrock_chat(payload):
    """One Converse call. Returns (status, openai-style json or error text)."""
    system, msgs = to_converse(payload["messages"])
    max_tokens = int(payload.get("max_tokens") or 4000)
    if "anthropic" not in BEDROCK_MODEL:
        # reasoning models (Kimi/Grok/etc.) spend output tokens on reasoning before the answer: raise the floor
        max_tokens = max(max_tokens, int(os.environ.get("TB_BEDROCK_MIN_MAX_TOKENS", "16000")))
    kw = {"modelId": BEDROCK_MODEL, "messages": msgs, "inferenceConfig": {"maxTokens": max_tokens}}
    if "anthropic" in BEDROCK_MODEL:  # output_config.effort is Anthropic-only; other models reject it
        kw["additionalModelRequestFields"] = {"output_config": {"effort": BEDROCK_EFFORT}}
    if system:
        kw["system"] = system
    try:
        r = await asyncio.to_thread(bedrock().converse, **kw)
    except Exception as e:  # botocore ClientError
        code = getattr(e, "response", {}).get("ResponseMetadata", {}).get("HTTPStatusCode", 500)
        name = getattr(e, "response", {}).get("Error", {}).get("Code", "")
        if name in ("ThrottlingException", "ServiceUnavailableException", "ModelNotReadyException", "InternalServerException", "ModelErrorException"):
            code = 429 if name == "ThrottlingException" else 503
        return code, str(e)[:500]
    # only plain text blocks (reasoningContent blocks are dropped); also strip inline <think>/<reasoning> tags
    text = "".join(b.get("text", "") for b in r["output"]["message"]["content"] if "text" in b)
    text = re.sub(r"<(think|thinking|reasoning)>[\s\S]*?</\1>", "", text).strip()
    stats["bedrockStops"][r.get("stopReason", "?")] = stats["bedrockStops"].get(r.get("stopReason", "?"), 0) + 1
    u = r.get("usage", {})
    stats["cacheReadIn"] = stats.get("cacheReadIn", 0) + u.get("cacheReadInputTokens", 0)
    stats["cacheWriteIn"] = stats.get("cacheWriteIn", 0) + u.get("cacheWriteInputTokens", 0)
    return 200, {"id": "tb", "object": "chat.completion", "model": BEDROCK_MODEL,
                 "choices": [{"index": 0, "message": {"role": "assistant", "content": text}, "finish_reason": "stop" if r.get("stopReason") == "end_turn" else r.get("stopReason")}],
                 "usage": {"prompt_tokens": u.get("inputTokens", 0), "completion_tokens": u.get("outputTokens", 0)}}

app = FastAPI()
client = httpx.AsyncClient(verify=CA, timeout=180)
sem = asyncio.Semaphore(CONCURRENCY)
embedder = TextEmbedding("BAAI/bge-small-en-v1.5")
stats = {"calls": 0, "retries": 0, "failed": 0, "tokensIn": 0, "tokensOut": 0, "embeds": 0, "bedrockStops": {}}


def json_part(text: str) -> str:
    """The JSON object/array in a reply (models wrap it in prose or ```json fences)."""
    t = re.sub(r"^```(?:json)?\s*|\s*```$", "", text.strip())
    for open_, close in (("{", "}"), ("[", "]")):
        i, j = t.find(open_), t.rfind(close)
        if i >= 0 and j > i:
            cand = t[i : j + 1]
            try:
                json.loads(cand)
                return cand
            except ValueError:
                pass
    return t


def has_keys(text: str, keys: list[str]) -> bool:
    try:
        d = json.loads(text)
    except ValueError:
        return False
    return isinstance(d, dict) and all(k in d for k in keys)


def unwrap(text: str, keys: list[str]) -> str:
    """Small models sometimes answer with the schema's shape ({"properties": {"edges": [...]}, "type": ...}) instead
    of an instance of it: when the expected keys are only found under "properties", that object is the answer."""
    if not keys:
        return text
    try:
        d = json.loads(text)
    except ValueError:
        return text
    if isinstance(d, dict) and not any(k in d for k in keys) and isinstance(d.get("properties"), dict) and any(k in d["properties"] for k in keys):
        inner = {k: v for k, v in d["properties"].items() if k in keys}
        # a property that is itself a schema fragment ({"type": "array", "items": ...}) carries no data
        if all(not (isinstance(v, dict) and "type" in v and ("items" in v or "properties" in v)) for v in inner.values()):
            return json.dumps(inner)
    return text


@app.post("/v1/chat/completions")
async def chat(req: Request):
    body = await req.json()
    requested_model = body.get("model", MODEL)
    messages = [dict(m) for m in body.get("messages", [])]
    rf = body.pop("response_format", None)
    want_json = False
    schema_keys: list[str] = []
    if rf and rf.get("type") in ("json_schema", "json_object"):
        schema_keys = list(((rf.get("json_schema") or {}).get("schema") or {}).get("properties", {}).keys())
        want_json = True
        schema = rf.get("json_schema", {}).get("schema") if rf.get("type") == "json_schema" else None
        note = "Reply with JSON only, no prose." + (
            f" The JSON Schema below DESCRIBES the shape of your reply; do not repeat the schema, write an object that follows it "
            f"(top-level keys: {', '.join((schema or {}).get('properties', {}).keys())}).\n{json.dumps(schema)}" if schema else "")
        if messages and messages[0].get("role") == "system" and isinstance(messages[0].get("content"), str):
            messages[0]["content"] += "\n\n" + note
        else:
            messages.insert(0, {"role": "system", "content": note})
    payload = {
        "model": MODEL,
        "messages": messages,
        "temperature": body.get("temperature", 0) or 0,
        "max_tokens": min(int(body.get("max_tokens") or body.get("max_completion_tokens") or 4000), 8000),
        "chat_template_kwargs": {"enable_thinking": False, "thinking": False},
    }
    for k in ("tools", "tool_choice", "stop", "top_p"):
        if k in body:
            payload[k] = body[k]
    last = None
    async with sem:
        for attempt in range(8):
            if attempt:
                stats["retries"] += 1
            try:
                if BACKEND == "bedrock":
                    status, bres = await bedrock_chat(payload)
                    r = None
                else:
                    resp = await client.post(f"{BASE}/chat/completions", headers={"authorization": f"Bearer {KEY}"}, json={k: v for k, v in payload.items() if not k.startswith("_")})
                    status, bres, r = resp.status_code, None, resp
                if status == 200:
                    j = bres if r is None else r.json()
                    stats["calls"] += 1
                    u = j.get("usage") or {}
                    stats["tokensIn"] += u.get("prompt_tokens", 0)
                    stats["tokensOut"] += u.get("completion_tokens", 0)
                    bad = None
                    for ch in j.get("choices", []):
                        msg = ch.get("message", {})
                        c = re.sub(r"<think>[\s\S]*?</think>", "", msg.get("content") or "").strip()
                        msg["content"] = unwrap(json_part(c), schema_keys) if want_json else c
                        msg.pop("reasoning_content", None)
                        if want_json and schema_keys and not has_keys(msg["content"], schema_keys):
                            bad = msg["content"]
                    if bad is not None and not payload.get("_retried"):
                        # the reply repeated the schema or missed its keys: ask once more, saying exactly what is wrong
                        stats["repairs"] = stats.get("repairs", 0) + 1
                        payload["messages"] = payload["messages"] + [
                            {"role": "assistant", "content": bad[:2000]},
                            {"role": "user", "content": f"That reply is not valid: it must be a JSON object whose top-level keys are {', '.join(schema_keys)}, filled with the actual data (not a schema). Reply again with JSON only."},
                        ]
                        payload["_retried"] = True
                        continue
                    j["model"] = requested_model
                    return JSONResponse(j)
                if status not in RETRY:
                    stats["failed"] += 1
                    if r is None:
                        return JSONResponse({"error": {"message": bres}}, status_code=status)
                    return JSONResponse(r.json() if r.headers.get("content-type", "").startswith("application/json") else {"error": r.text[:500]}, status_code=status)
                last = f"HTTP {status}" + (f": {bres[:200]}" if r is None else "")
                ra = r.headers.get("retry-after") if r is not None else None
                wait = float(ra) if ra and ra.replace(".", "").isdigit() else min(60, 2 * 2**attempt) * (0.5 + random.random())
            except (httpx.TransportError, httpx.TimeoutException) as e:
                last = repr(e)
                wait = min(60, 2 * 2**attempt) * (0.5 + random.random())
            await asyncio.sleep(wait)
    stats["failed"] += 1
    return JSONResponse({"error": {"message": f"NVIDIA call failed after retries: {last}"}}, status_code=503)


@app.post("/v1/embeddings")
async def embeddings(req: Request):
    body = await req.json()
    inp = body.get("input")
    texts = [inp] if isinstance(inp, str) else list(inp)
    vecs = await asyncio.to_thread(lambda: [v.tolist() for v in embedder.embed(texts)])
    stats["embeds"] += len(texts)
    return {"object": "list", "model": body.get("model", "bge-small"), "data": [{"object": "embedding", "index": i, "embedding": v} for i, v in enumerate(vecs)], "usage": {"prompt_tokens": 0, "total_tokens": 0}}


@app.get("/v1/models")
async def models():
    return {"object": "list", "data": [{"id": BEDROCK_MODEL if BACKEND == "bedrock" else MODEL, "object": "model", "created": int(time.time()), "owned_by": "nvidia"}]}


@app.get("/stats")
async def get_stats(reset: int = 0):
    s = dict(stats)
    if reset:
        for k in stats:
            stats[k] = {} if k == "bedrockStops" else 0
    return s


if __name__ == "__main__":
    uvicorn.run(app, host="127.0.0.1", port=int(os.environ.get("TB_PROXY_PORT", "8899")), log_level="warning")
