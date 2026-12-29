<p align="center">
  <img src="assets/logo.svg" width="96" height="96" alt="TruthBench logo">
</p>

<h1 align="center">TruthBench</h1>

<p align="center">
  <b>Does your AI answer from what is true <i>now</i>, <i>for this person</i>, <i>at this time</i>,<br>
  or from whatever text looks most similar to the question?</b>
</p>

<p align="center">
  <a href="LICENSE"><img alt="License: Apache-2.0" src="https://img.shields.io/badge/license-Apache--2.0-blue.svg"></a>
  <a href="https://github.com/infrenic/truthbench/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/infrenic/truthbench/actions/workflows/ci.yml/badge.svg"></a>
  <img alt="Node 22.18+" src="https://img.shields.io/badge/node-%E2%89%A522.18-339933?logo=nodedotjs&logoColor=white">
  <img alt="Python via uv" src="https://img.shields.io/badge/python-uv-3776AB?logo=python&logoColor=white">
  <img alt="Scoring: deterministic, no LLM judge" src="https://img.shields.io/badge/scoring-deterministic%2C%20no%20LLM%20judge-success">
  <img alt="Systems compared" src="https://img.shields.io/badge/systems-LightRAG%20%7C%20GraphRAG%20%7C%20Graphiti%20%7C%20Neo4j%20%7C%20Keel-informational">
  <a href="CONTRIBUTING.md"><img alt="PRs welcome" src="https://img.shields.io/badge/PRs-welcome-brightgreen.svg"></a>
</p>

<p align="center">
  <a href="#-results">Results</a> ·
  <a href="ANALYSIS.md">Analysis &amp; charts</a> ·
  <a href="#-run-it">Run it</a> ·
  <a href="ADAPTERS.md">Add your system</a> ·
  <a href="CONTRIBUTING.md">Contribute</a>
</p>

---

Most retrieval benchmarks ask questions whose answer sits in one passage that never changes. Real company knowledge
does not behave like that. Prices change and the old page is still indexed. A refund policy has a regional exception
and an effective date. A 2024 help article contradicts the 2026 policy. A partner sheet disagrees with the pricing
page and nothing says which one is right. "Who do I escalate to?" needs three documents. "How many plans include
SSO?" needs every plan page. TruthBench measures exactly these failure modes, with deterministic scoring and no LLM
judge.

<p align="center">
  <img src="charts/large-category.svg" alt="Accuracy by question category on the large set" width="860">
  <br><sub>Accuracy by category on the large set (75 questions). Every chart is regenerated from the saved results by <code>node analyze.ts</code>.</sub>
</p>

## ✨ Highlights

- 🧪 **Truth problems, not trivia:** stale sources, audience-scoped exceptions, effective dates, contradictions, edits and "what was it before".
- 🎯 **Deterministic scoring:** gold answers come from seeded ground-truth tables; no LLM judge anywhere.
- ⚖️ **Same answerer for everyone:** every system only hands over a context; one model and one prompt answer them all.
- 💸 **Cost next to accuracy:** indexing time, LLM calls and the cost of absorbing an edit are reported for every system.
- 🔁 **Reproducible:** datasets regenerate byte for byte; every retrieved context and every answer is committed.

Background reading: [why AI assistants give outdated answers](https://news.infrenic.com/article/why-ai-assistants-give-outdated-answers?utm_source=github&utm_medium=referral&utm_campaign=truthbench) and [what the answering models cost per million tokens](https://news.infrenic.com/article/llm-api-pricing-comparison?utm_source=github&utm_medium=referral&utm_campaign=truthbench).
- 🧩 **Bring your own system:** write one JSON line per question ([ADAPTERS.md](ADAPTERS.md)) and you are on the board.
- 🔄 **Latest run, one model throughout:** on the blind set every system was indexed and answered with Kimi K3.1 on
  Amazon Bedrock ([results below](#same-model-for-indexing-and-answering-kimi-k31-blind-set)); the earlier
  Nemotron runs are kept as they were.

## 🔍 What it measures

| category | what the system has to get right |
| --- | --- |
| 📌 `fact` | a single value stated in one document (baseline sanity) |
| 🌍 `scoped` | the answer **for this audience**: a regional exception (EU, Australia, ...) overrides the default |
| 🗞️ `stale_source` | an outdated help article vs the current policy: answer from the current one |
| 📅 `temporal` | dated facts inside one document ("from 1 March ... before that ..."): answer for the time asked about |
| ⚔️ `conflict` | two undated sources disagree: say so and give both, rather than silently picking one |
| 🧮 `aggregate` | count, cheapest, maximum, comparisons across many documents |
| 🔗 `multi_hop` | API → depends on service → owned by team → led by person (three documents) |
| 🚫 `unanswerable` | the answer is not in the corpus: say you don't know |
| 🗺️ `overview` | a summary across the plan family (small set only) |
| ✏️ `update` | **after the v2 edits**: the new price, the new SSO tier, the shorter refund window, the new team lead |
| ⏪ `history` | **after the v2 edits**, asked about the past: "how much did it cost in June?" |

Every set has two phases. **v1**: the corpus is ingested and the v1 questions are asked. **v2**: a handful of
documents are edited in place (same file name, new content), the system applies the edits its own way, and the v2
questions (`update`, `history`) are asked. Update cost (time and LLM calls to apply the edits) is reported next to
accuracy, because a system that must re-index everything for one price change is a different product from one that
does not.

## 🗂️ Datasets

All three are generated by deterministic, seeded TypeScript (no LLM). Every gold answer comes from a ground-truth
table in the generator, so it is exact. The companies, people and numbers are fictional.

| set | generator | company | docs (v1 / edited in v2) | questions |
| --- | --- | --- | --- | --- |
| small | `gen.ts` → `data/` | Lumora (cloud file storage) | 29 / 4 | 44 |
| large | `gen-large.ts` → `data-large/` | Lumora, ~8x larger, hard distractors | 199 / 6 | 75 |
| blind | `gen-blind.ts` → `data-blind/` | Nimbra (business phone platform), every name and value drawn from a seed | 197 / 5 | 70 |
| blind, seed 44 | `TB_SEED=44 TB_OUT=data-blind44 node gen-blind.ts` → `data-blind44/` | same generator, different seed: different names and values | 197 / 5 | 70 |

The **blind** set is the held-out one: different company, different attributes, different sentence patterns, and a
seed (`TB_SEED`, default 90210) you can change to get a fresh corpus nobody has seen. The small and large sets were
used while developing the systems in this repository, so treat blind as the cleanest comparison.

Layout of each set: `corpus/v1/*.md` (the whole corpus), `corpus/v2/*.md` (only the edited documents; each replaces
the v1 file with the same name), and `questions.json`:

```json
{ "today": "2026-12-01", "questions": [
  { "id": "v2-price-growth", "phase": "v2", "category": "update",
    "q": "How much does the Growth plan cost per month?", "gold": ["45"], "forbid": ["39"] } ] }
```

Scoring (`score.ts`): every `gold` item must appear (numbers match as whole numbers: `14` does not match `140`); or
one `anyOf` group must appear in full (alternative phrasings, used for conflicts and counts); and a `forbid` value
(the stale or wrong one) appearing **before** the gold value makes the answer wrong, so "now 45, it was 39" passes and
"39 ... actually 45" does not.

## ⚖️ Fairness rules

- **Same answer model and prompt for every system.** Systems only hand over a context; `answer.ts` asks the same
  model with the same system prompt for every system. Answers generated by a system itself are never used.
- **Same context cap.** Every context is cut to 10,000 characters (`TB_CONTEXT_CHARS`) before answering.
- **Same model for indexing.** Every adapter that needs an LLM to build its index uses the same model, through
  `baselines/proxy.py` (GraphRAG, Graphiti, Neo4j) or the same client settings (LightRAG).
- **Retries, never infrastructure losses.** Every model call retries 408/409/425/429/5xx and network errors with
  exponential backoff and jitter, honouring `Retry-After` (`llm.ts`, `proxy.py`, LightRAG's `run.py`). An answer call
  that still fails is stored as `ERROR ...` and asked again by `TB_RESCORE=1 node answer.ts`; it is never scored as
  wrong. `verify-results.sh` refuses to pass while any `ERROR` answer remains.
- **Same embedder.** Every system that embeds uses local `BAAI/bge-small-en-v1.5` (via fastembed; the proxy serves
  it on `/v1/embeddings` for libraries that expect an OpenAI-style endpoint).
- **Deterministic scoring.** No LLM judge. `node analyze.ts` re-scores every saved answer from scratch.
- **Documented settings.** Each baseline's settings are in its `run.py` docstring (retrieval mode, chunking, update
  path). Defaults are used unless the docstring says otherwise.

The `results/`, `results-large/` and `results-blind/` runs used `TB_MODEL=nvidia/nemotron-3-ultra-550b-a55b` (NVIDIA
API, thinking off, temperature 0) for answering. The `results-blind-kimi/` and `results-blind44-kimi/` runs used Kimi
K3.1 on Amazon Bedrock for both indexing and answering (details below). The header of each `results*/report.md`
names its answer model.

## 📊 Results

Systems: `lightrag` (LightRAG 1.5.x, `mix` mode), `graphrag` (Microsoft GraphRAG 3.x, local search), `graphiti`
(Graphiti temporal knowledge graph on FalkorDB), `neo4j` (official `neo4j-graphrag`: `SimpleKGPipeline` with an
extracted schema + `HybridCypherRetriever`), and `keel-*` (Keel, a closed-source system; see the caveats).
Keel run names: `keel-off` = passage retrieval with no LLM at index time; `keel-on` = its LLM knowledge-compiler mode;
`-t1/-t2/-t3` = repeated runs of the same build; `-v3`, `-fixed` = later builds; `keel-on-<commit>` = the compiler
mode at that Keel commit. `neo4j-k15` = the same Neo4j index queried with `top_k=15` instead of 6. Each run is listed
separately rather than picking the best.

### Same model for indexing and answering: Kimi K3.1 (blind set)

In these runs every system built its index with Kimi K3.1 (`us.moonshotai.kimi-k3.1` on Amazon Bedrock, through
`baselines/proxy.py` with `TB_BACKEND=bedrock`) and every context was answered by the same model with the same prompt
and the same 10,000-character context cap. No temperature is set (model default) and reasoning output is discarded;
only the final answer text is scored. Embeddings are the shared local `bge-small-en-v1.5`, as before.

**Seed 90210** (`data-blind/`, the published blind set; `results-blind-kimi/`), one run per system:

| category | keel-on-375b4c3 | keel-on-d1497e1 | lightrag | neo4j-k15 | neo4j |
| --- | --- | --- | --- | --- | --- |
| fact (12) | 100% | 100% | 100% | 100% | 100% |
| scoped (16) | 100% | 100% | 100% | 100% | 100% |
| stale_source (3) | 100% | 100% | 67% | 67% | 67% |
| temporal (4) | 100% | 100% | 100% | 100% | 100% |
| conflict (2) | 100% | 100% | 100% | 100% | 100% |
| aggregate (6) | 100% | 100% | 100% | 100% | 100% |
| multi_hop (10) | 100% | 70% | 80% | 60% | 10% |
| unanswerable (4) | 100% | 100% | 100% | 100% | 100% |
| update (8) | 88% | 75% | 88% | 88% | 75% |
| history (5) | 100% | 100% | 20% | 20% | 20% |
| **all** | **99% (69/70)** | **93% (65/70)** | **89% (62/70)** | **86% (60/70)** | **77% (54/70)** |
| index v1: LLM calls | 212 | 207 | 421 | (shares neo4j's index) | 394 |
| apply edits v2: LLM calls | 8 | 8 | 17 | (shares neo4j's index) | 10 |

**Seed 44** (`data-blind44/`, `results-blind44-kimi/`), Keel only: `keel-on-5d4d2fe` answered 100% (70/70), every
category 100%, with 212 LLM calls to index and 8 to apply the edits.

What these runs do and do not show:

- **Competitors were run on seed 90210 only.** Seed 44 has a single Keel run and no baseline, so it is a check that
  Keel's result holds on a corpus with different names and values, not a comparison.
- **The 99% on seed 90210 is Keel commit `375b4c3`.** The code deployed now is commit `5d4d2fe`; it was run on seed 44
  only (100%), not on seed 90210. `d1497e1` is an earlier build on the same set (93%) and is listed too.
- **One run per system.** LLM extraction varies run to run (see the repeated Nemotron runs below), so small
  differences between systems should not be over-read.
- **Where the systems differ:** the remaining questions are `multi_hop` (three documents chained), `history` (the value
  before an edit) and a few `update` and `stale_source` questions. The per-question lists are in
  [ANALYSIS.md](ANALYSIS.md#blind-kimi).
- **Token counts are not compared here.** For these runs the input-token counts reported by the Bedrock endpoint look
  incomplete and the output counts include reasoning tokens, so the ingest files keep them under `endpointTokens` for
  reference only. LLM calls and wall time are reported as measured; wall time is noisy because every system shared
  one rate-limited endpoint.
- The Keel caveats below (closed source, built by the authors of this benchmark) apply to these runs as well.

To reproduce a baseline run: start the proxy with `NVIDIA_API_KEY=unused TB_BACKEND=bedrock
TB_BEDROCK_MODEL=us.moonshotai.kimi-k3.1` (AWS credentials in the environment); run the adapter with
`TB_SET=blind TB_MODEL=kimi-k3.1 NVIDIA_BASE_URL=http://127.0.0.1:8899/v1 NVIDIA_API_KEY=unused`; copy its
`contexts/` and `ingest/` files into `results-blind-kimi/`; then answer with the same `NVIDIA_*` and `TB_MODEL`
variables and `TB_SET=blind-kimi TB_DATA=data-blind node answer.ts <system>`.

The tables generated from every results set, including these two, follow.

<!-- results:start -->
<!-- generated by node analyze.ts from results*/ — do not edit by hand -->

#### small (data/), Nemotron: 44 questions

| category | graphiti | graphrag | keel-off | keel-on-t1 | keel-on-t2 | keel-on-t3 | lightrag | neo4j |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| fact (10) | 90% | 90% | 100% | 100% | 100% | 100% | 100% | 100% |
| scoped (6) | 100% | 0% | 100% | 100% | 100% | 100% | 83% | 100% |
| stale_source (1) | 100% | 0% | 100% | 100% | 100% | 100% | 100% | 100% |
| temporal (2) | 100% | 0% | 100% | 100% | 100% | 100% | 100% | 100% |
| conflict (1) | 100% | 0% | 100% | 100% | 100% | 100% | 0% | 100% |
| aggregate (5) | 80% | 80% | 80% | 100% | 100% | 100% | 100% | 80% |
| multi_hop (5) | 100% | 100% | 100% | 100% | 100% | 100% | 100% | 100% |
| unanswerable (3) | 100% | 100% | 100% | 100% | 100% | 100% | 100% | 100% |
| overview (1) | 100% | 100% | 100% | 100% | 100% | 100% | 100% | 100% |
| update (7) | 86% | 57% | 86% | 100% | 86% | 100% | 71% | 86% |
| history (3) | 67% | 0% | 33% | 100% | 100% | 100% | 33% | 33% |
| **all** | **91% (40/44)** | **59% (26/44)** | **91% (40/44)** | **100% (44/44)** | **98% (43/44)** | **100% (44/44)** | **86% (38/44)** | **91% (40/44)** |
| index v1: s, LLM calls | 1,801 s, 122 | 771 s, 84 | 8 s, 0 | 263 s, 35 | 452 s, 35 | 318 s, 37 | 264 s, 58 | 1,177 s, 58 |
| apply edits v2: s, LLM calls | 325 s, 32 | 335 s, 26 | 1 s, 0 | 55 s, 7 | 45 s, 7 | 49 s, 7 | 121 s, 8 | 343 s, 8 |
| retrieval p50 / p95 ms | 137 / 233 | 7,735 / 36,144 | 146 / 180 | 142 / 179 | 146 / 216 | 126 / 146 | 2,659 / 8,227 | 27 / 65 |
| avg context sent (chars) | 3,748 | 10,000 | 2,550 | 2,932 | 2,976 | 2,935 | 10,000 | 2,580 |

#### large (data-large/), Nemotron: 75 questions

| category | graphiti | graphrag | keel-off | keel-off-v3 | keel-on-fixed | keel-on-t1 | keel-on-v3 | keel-on-v3r2 | lightrag | neo4j |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| fact (16) | 88% | 0% | 100% | 100% | 100% | 100% | 100% | 100% | 100% | 100% |
| scoped (16) | 75% | 100% | 100% | 100% | 100% | 100% | 100% | 100% | 94% | 100% |
| stale_source (3) | 67% | 33% | 67% | 67% | 100% | 100% | 100% | 100% | 100% | 33% |
| temporal (4) | 100% | 0% | 100% | 100% | 100% | 100% | 100% | 100% | 100% | 100% |
| conflict (2) | 50% | 0% | 0% | 0% | 100% | 50% | 100% | 100% | 100% | 50% |
| aggregate (6) | 33% | 17% | 50% | 83% | 100% | 100% | 100% | 83% | 83% | 67% |
| multi_hop (10) | 0% | 0% | 80% | 80% | 100% | 70% | 100% | 100% | 50% | 60% |
| unanswerable (4) | 100% | 100% | 100% | 100% | 100% | 100% | 100% | 100% | 100% | 100% |
| update (9) | 56% | 22% | 89% | 89% | 100% | 100% | 100% | 100% | 78% | 78% |
| history (5) | 100% | 0% | 20% | 20% | 100% | 80% | 80% | 60% | 20% | 20% |
| **all** | **65% (49/75)** | **32% (24/75)** | **83% (62/75)** | **85% (64/75)** | **100% (75/75)** | **93% (70/75)** | **99% (74/75)** | **96% (72/75)** | **83% (62/75)** | **80% (60/75)** |
| index v1: s, LLM calls | 1,828 s, 745 | 968 s, 439 | n/a | 44 s, 0 | 3,140 s, 221 | 3,534 s, 213 | 1,311 s, 223 | 1,162 s, 222 | 6,355 s, 439 | 6,863 s, 399 |
| apply edits v2: s, LLM calls | 226 s, 65 | 132 s, 33 | n/a | 1 s, 0 | 67 s, 9 | 108 s, 9 | 49 s, 9 | 61 s, 9 | 335 s, 25 | 296 s, 12 |
| retrieval p50 / p95 ms | 120 / 209 | 4,556 / 343,365 | 187 / 249 | 186 / 274 | 142 / 196 | 149 / 190 | 139 / 189 | 221 / 267 | 2,641 / 58,491 | 82 / 128 |
| avg context sent (chars) | 5,640 | 8,678 | 2,232 | 2,220 | 3,399 | 3,082 | 3,625 | 3,828 | 10,000 | 2,857 |

#### blind (data-blind/, seed 90210), Nemotron: 70 questions

| category | keel-off-v3 | keel-on-v3 | keel-on-v3r2 | lightrag | neo4j |
| --- | --- | --- | --- | --- | --- |
| fact (12) | 100% | 100% | 100% | 100% | 100% |
| scoped (16) | 100% | 100% | 100% | 100% | 100% |
| stale_source (3) | 33% | 100% | 100% | 67% | 33% |
| temporal (4) | 100% | 100% | 100% | 75% | 100% |
| conflict (2) | 50% | 100% | 100% | 50% | 100% |
| aggregate (6) | 100% | 100% | 100% | 83% | 83% |
| multi_hop (10) | 10% | 30% | 30% | 50% | 30% |
| unanswerable (4) | 100% | 100% | 100% | 100% | 100% |
| update (8) | 75% | 75% | 75% | 75% | 88% |
| history (5) | 20% | 40% | 40% | 0% | 20% |
| **all** | **74% (52/70)** | **83% (58/70)** | **83% (58/70)** | **77% (54/70)** | **79% (55/70)** |
| index v1: s, LLM calls | 88 s, 0 | 1,302 s, 209 | 30,244 s, 211 | 1,594 s, 413 | 914 s, 400 |
| apply edits v2: s, LLM calls | 1 s, 0 | 61 s, 8 | 60 s, 8 | 126 s, 16 | 34 s, 10 |
| retrieval p50 / p95 ms | 205 / 519 | 146 / 192 | 144 / 196 | 2,032 / 5,327 | 29 / 112 |
| avg context sent (chars) | 2,059 | 3,033 | 3,015 | 10,000 | 2,876 |

#### blind, Kimi K3.1 (data-blind/, seed 90210): 70 questions

| category | keel-on-375b4c3 | keel-on-d1497e1 | lightrag | neo4j | neo4j-k15 |
| --- | --- | --- | --- | --- | --- |
| fact (12) | 100% | 100% | 100% | 100% | 100% |
| scoped (16) | 100% | 100% | 100% | 100% | 100% |
| stale_source (3) | 100% | 100% | 67% | 67% | 67% |
| temporal (4) | 100% | 100% | 100% | 100% | 100% |
| conflict (2) | 100% | 100% | 100% | 100% | 100% |
| aggregate (6) | 100% | 100% | 100% | 100% | 100% |
| multi_hop (10) | 100% | 70% | 80% | 10% | 60% |
| unanswerable (4) | 100% | 100% | 100% | 100% | 100% |
| update (8) | 88% | 75% | 88% | 75% | 88% |
| history (5) | 100% | 100% | 20% | 20% | 20% |
| **all** | **99% (69/70)** | **93% (65/70)** | **89% (62/70)** | **77% (54/70)** | **86% (60/70)** |
| index v1: s, LLM calls | 1,448 s, 212 | 1,443 s, 207 | 925 s, 421 | 567 s, 394 | n/a |
| apply edits v2: s, LLM calls | 82 s, 8 | 83 s, 8 | 117 s, 17 | 31 s, 10 | n/a |
| retrieval p50 / p95 ms | 523 / 589 | 523 / 590 | 2,080 / 2,681 | 54 / 104 | 47 / 93 |
| avg context sent (chars) | 3,227 | 3,245 | 10,000 | 2,355 | 4,929 |

#### blind seed 44, Kimi K3.1, Keel only (data-blind44/): 70 questions

| category | keel-on-5d4d2fe |
| --- | --- |
| fact (12) | 100% |
| scoped (16) | 100% |
| stale_source (3) | 100% |
| temporal (4) | 100% |
| conflict (2) | 100% |
| aggregate (6) | 100% |
| multi_hop (10) | 100% |
| unanswerable (4) | 100% |
| update (8) | 100% |
| history (5) | 100% |
| **all** | **100% (70/70)** |
| index v1: s, LLM calls | 1,337 s, 212 |
| apply edits v2: s, LLM calls | 82 s, 8 |
| retrieval p50 / p95 ms | 520 / 577 |
| avg context sent (chars) | 3,331 |

<!-- results:end -->

The full analysis, with charts (accuracy by category, accuracy vs indexing cost, update cost, latency, context size,
a per-question pass/fail matrix and a failure taxonomy per system), is in **[ANALYSIS.md](ANALYSIS.md)**. Every
context is in `results*/contexts/*.jsonl` and every answer in `results*/answers/*.jsonl`.

## 💰 Indexing cost: Keel compiler vs Neo4j GraphRAG

Tokens are metered by each system's own counter (Keel's run meter, the shared proxy for Neo4j), same model
(`nemotron-3-ultra-550b-a55b`), same local embedder. Neither system makes a model call at query time.

| | Keel compiler (`keel-on-v3`) | Neo4j GraphRAG (`neo4j`) | ratio |
| --- | --- | --- | --- |
| build, large (199 docs): tokens in / out | 264k / 54k | 916k / 115k | **3.2x fewer** |
| build, blind (197 docs): tokens in / out | 238k / 44k | 920k / 110k | **3.7x fewer** |
| apply edits, large: tokens in / out | 12.3k / 2.3k | 29.2k / 6.7k | 2.5x fewer |
| apply edits, blind: tokens in / out | 9.4k / 2.1k | 24.1k / 4.8k | 2.5x fewer |
| build per 1,000 docs at $3 / $15 per M tokens | ~$7–8 | ~$22–23 | |
| build per 1,000 docs at $0.20 / $0.60 per M tokens | ~$0.40 | ~$1.50 | |

Why: Keel compiles tables without a model, skips boilerplate sections, batches only claim-bearing sections, and
recompiles only the sections an edit changed; the Neo4j pipeline extracts every chunk and has no incremental mode
(an edited document is deleted and re-extracted). Wall-clock times are in the tables above but are noisy: every
system shared one rate-limited API.

## 🧭 Read the numbers honestly

- **Synthetic, English-only corpus.** It is built to isolate truth problems (staleness, scope, time, conflict,
  edits), not to resemble any particular company's wiki. Real corpora are messier in other ways.
- **Small categories are noisy.** `conflict`, `stale_source`, `overview` and `temporal` have one to four questions per
  set; one answer moves them by 25 to 100 points. Read them as examples, not rates.
- **Baselines run with documented settings,** mostly library defaults with the shared model. A different retrieval
  mode, a larger answer model, or tuned prompts could change their scores; runs that do are welcome.
- **Keel is closed-source and was built by the authors of this benchmark** ([Infrenic](https://infrenic.com/?utm_source=github&utm_medium=referral&utm_campaign=truthbench)). Its adapter lives in a private
  repository. Its contexts, answers and ingest costs are published here, so anyone can re-score them and inspect
  exactly what it retrieved, but outsiders cannot re-run its indexing. Keel's `keel-on` mode also reads the
  audience and the "as of" date from the question with a few rules before retrieving; the baselines have no such
  parameters. Treat its numbers with all of that in mind, and prefer the blind set.
- **GraphRAG's low large-set score is a configuration effect, not a crash.** With default local-search settings its
  context is filled by the same few community reports for almost every question; under the shared 10,000-character
  cap they push out the entity and text-unit sections that hold the facts. A tuned context budget would likely score
  higher. Submissions with better settings are welcome as a separate run name.
- **Latency** includes any model calls a system makes at query time, through a rate-limited API with retries.
- **LLM extraction varies run to run,** which is why repeated runs are listed.

Independent runs, new adapters, and new datasets are very welcome: see [CONTRIBUTING.md](CONTRIBUTING.md).

## 🚀 Run it

Requirements: Node 22.18+ (runs `.ts` directly with built-in type stripping, no install step), and for the Python
baselines [`uv`](https://docs.astral.sh/uv/) and Docker. The model key is read from `NVIDIA_API_KEY` (or the file
`~/.nvidia_key`). To use another OpenAI-compatible endpoint, set `NVIDIA_BASE_URL` and `TB_MODEL`.

```bash
# 1. datasets (already committed; regenerating is deterministic)
node gen.ts && node gen-large.ts && node gen-blind.ts        # TB_SEED=<n> node gen-blind.ts for a fresh blind set

# 2. the shared model proxy (needed by graphrag, graphiti, neo4j; serves the local embedder too)
export NVIDIA_API_KEY=...
baselines/start-proxy.sh                                     # 127.0.0.1:8899, GET /stats for call and token counts

# 3. a baseline; TB_SET selects the set (empty = small, or large, blind)
cd baselines/lightrag && TB_SET=large uv run python run.py   # writes results-large/contexts/lightrag.jsonl + ingest
cd baselines/graphrag && TB_SET=large uv run python run.py
docker run -d --name tb-falkordb -p 127.0.0.1:6380:6379 falkordb/falkordb:latest
cd baselines/graphiti && TB_SET=large uv run python run.py
docker run -d --name tb-neo4j -p 127.0.0.1:7688:7687 -e NEO4J_AUTH=neo4j/truthbench123 -e 'NEO4J_PLUGINS=["apoc"]' neo4j:5
cd baselines/neo4j && TB_SET=large uv run python run.py

# 4. answer and score (same model and prompt for every system), then the analytics
TB_SET=large node answer.ts                  # all systems with contexts, or: node answer.ts lightrag neo4j
TB_SET=large TB_RESCORE=1 node answer.ts     # re-score saved answers, re-ask only failed calls
./verify-results.sh                          # fails while any ERROR answer is left
node analyze.ts                              # ANALYSIS.md, charts/, and the results block in this README
```

`node analyze.ts` needs no key and no network: it only reads `results*/` and `data*/`. Behind TLS inspection, set
`NODE_EXTRA_CA_CERTS` (Node) and `SSL_CERT_FILE` (Python) to your CA bundle.

## 🧩 Add a system

Write one JSON line per question with the context your system retrieved, and (optionally) one JSON file with what
indexing and applying the edits cost. The exact format is in **[ADAPTERS.md](ADAPTERS.md)**; the four adapters in
`baselines/` are working examples.

## 📁 Repository layout

```
gen.ts, gen-large.ts, gen-blind.ts   dataset generators (seeded, no LLM)
data/, data-large/, data-blind/      corpus/v1, corpus/v2 (edited docs), questions.json (with gold)
data-blind44/                        the blind generator with TB_SEED=44
answer.ts                            shared answerer: same model + prompt + context cap for every system
score.ts                             deterministic scorer
llm.ts                               OpenAI-compatible chat client with retry and a concurrency limit
analyze.ts                           analytics: ANALYSIS.md, charts/*.svg, README results block
baselines/                           lightrag, graphrag, graphiti, neo4j adapters + the shared model proxy
results*/                            contexts/, answers/, ingest/, report.md, summary.json per set
results-blind-kimi/, -blind44-kimi/  blind runs indexed and answered with Kimi K3.1 (seed 90210, seed 44)
```

## 📝 Cite

If you use TruthBench in a paper or a report, please cite it ([CITATION.cff](CITATION.cff)):

```bibtex
@software{truthbench2026,
  title  = {TruthBench: does your AI answer from what is true now, for this person, at this time?},
  author = {{Infrenic}},
  year   = {2026},
  url    = {https://github.com/infrenic/truthbench},
  license = {Apache-2.0}
}
```

## 🤝 Community

- Questions, wrong gold answers, new systems: [open an issue](https://github.com/infrenic/truthbench/issues/new/choose).
- Please follow the [Code of Conduct](CODE_OF_CONDUCT.md). Security reports: see [SECURITY.md](SECURITY.md).

## 📄 License

Apache-2.0, see [LICENSE](LICENSE). Copyright [Infrenic](https://infrenic.com/?utm_source=github&utm_medium=referral&utm_campaign=truthbench).
