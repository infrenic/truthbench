# Adapter protocol

A system takes part in TruthBench by writing files. It never answers questions itself: `answer.ts` turns its
retrieved context into an answer with the same model and prompt as every other system. This page is derived from
`answer.ts` and `analyze.ts`; if they disagree with it, the code wins (and please open an issue).

`<set>` below is the value of `TB_SET`: empty for the small set (`data/`, `results/`), or `large`, `blind`
(`data-large/`, `results-large/`, ...). `<system>` is any file-name-safe name, e.g. `mysystem` or `mysystem-hybrid`.
A results set may reuse another set's data: `results-blind-kimi/` answers `data-blind/` (`TB_DATA=data-blind` for
`answer.ts`, `DATA_DIR` in `analyze.ts`); it exists to keep runs with a different model apart.

## 1. What your adapter must do

1. Read `data<-set>/corpus/v1/*.md` (the whole corpus) and index it however you like.
2. For every question in `data<-set>/questions.json` with `"phase": "v1"`, retrieve a context using **only the
   question text** (`q`). Do not read `gold`, `anyOf`, `forbid`, `category` or `id` to decide what to retrieve.
3. Apply the edits: every file in `data<-set>/corpus/v2/*.md` **replaces** the v1 file with the same name (no files
   are added or deleted). Use your system's normal update path and say what it is in your README.
4. For every question with `"phase": "v2"`, retrieve a context again.
5. Write the two files below. Then run `TB_SET=<set> node answer.ts <system>` and `node analyze.ts`.

`today` in `questions.json` is the date the answerer is told ("Today is ..."). The generators also record the
dates the corpus phases represent (small set: `v1Date`, `v2Date`); you may use them as document timestamps if your
system needs one, and must say so.

## 2. `results<-set>/contexts/<system>.jsonl` (required)

One JSON object per line, one line per question (v1 and v2 together, any order):

| field | type | required | meaning |
| --- | --- | --- | --- |
| `id` | string | yes | the question's `id` from `questions.json` |
| `phase` | `"v1"` \| `"v2"` | yes | the question's `phase`; `(phase, id)` is the key that matches a question |
| `context` | string | yes | the text handed to the answerer. Plain text, any format (passages, facts, triples, JSON). It is cut to the first `TB_CONTEXT_CHARS` (default 10,000) characters, so put the most useful material first. An empty string is allowed and is answered as "(nothing found)". |
| `ms` | number | recommended | retrieval latency for this question in milliseconds, measured around the retrieval call only (not indexing, not answering). Include any LLM calls your retrieval makes. Missing values count as 0 in `report.md` and are skipped in `ANALYSIS.md`. |

Lines whose `(phase, id)` is not in `questions.json` are ignored. Extra fields are ignored.

```json
{"id":"v2-price-growth","phase":"v2","context":"[pricing.md] Growth: $45 per month from 1 September 2026 (was $39).","ms":142}
```

## 3. `results<-set>/ingest/<system>.json` (optional, strongly recommended)

The cost of building the index (`v1`) and of applying the edits (`v2`):

```json
{
  "v1": { "ms": 263146, "llmCalls": 35, "tokensIn": 135208, "tokensOut": 19152 },
  "v2": { "ms": 54927, "llmCalls": 7, "tokensIn": 20083, "tokensOut": 4318, "method": "delete + re-insert edited docs" }
}
```

| field | meaning |
| --- | --- |
| `v1.ms` | wall time to index the v1 corpus, ms (read by `answer.ts` and `analyze.ts`) |
| `v1.llmCalls` | chat-completion calls made while indexing (0 if none) |
| `v2.ms`, `v2.llmCalls` | the same for applying the v2 edits |
| `tokensIn`, `tokensOut` | optional prompt / completion token counts; `analyze.ts` plots accuracy vs tokens when at least two systems report them |
| any other key | kept as documentation (e.g. `method`, `failedDocs`, or GraphRAG's `v2_update_command`); `analyze.ts` shows `v2.method` as a note |

Counting calls and tokens: the easiest way is to send every model call through `baselines/proxy.py` and read
`GET /stats?reset=1` before and after each phase, which is what the GraphRAG, Graphiti and Neo4j adapters do.

## 4. What `answer.ts` writes (for reference)

`results<-set>/answers/<system>.jsonl`, one line per question:
`{id, phase, category, q, answer, correct, reason, ctxChars, ms}` (`ctxChars` is the length after the cap, `ms` is
copied from your context line), plus `report.md` and `summary.json` for the whole set. `analyze.ts` re-scores
`answer` against the current gold instead of trusting the stored `correct`.

## 5. Rules for a fair submission

- The model that builds your index should be the shared one (`TB_MODEL` through `baselines/proxy.py` or the same
  endpoint). If your system cannot use it, report which model it used, and expect it to be listed separately.
- Embeddings: use `BAAI/bge-small-en-v1.5` (the proxy serves it at `/v1/embeddings`), or say what you used.
- No per-question tuning, no reading gold, no hand-written rules keyed to these companies' names or values. Generic
  query understanding (e.g. reading a date or a region from the question) is allowed if you document it, because it
  is part of what a system does.
- Publish the contexts, the ingest file and your adapter code, so others can re-score and re-run.

## Closed-source systems

A closed system can take part the same way: publish its `contexts/*.jsonl` and `ingest/*.json`, and anyone can
re-answer and re-score them. Its indexing cannot be re-run by outsiders, and the results should say so. **Keel**
is such a system here: its adapter lives in a private repository, its contexts, answers and ingest costs are in
`results*/`, and its scores can be re-checked but its indexing cannot be reproduced from this repository.
