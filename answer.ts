/*
  Answers every question from each system's retrieved context with the SAME model and prompt, scores the answers,
  and writes results/report.md. Systems differ only in the context they hand over (capped at the same size).

  Input:  results/contexts/<system>.jsonl  lines {id, phase, context, ms}
          results/ingest/<system>.json      {v1: {ms, llmCalls}, v2: {...}} (optional)
  Usage:  node answer.ts [system ...]   (default: every contexts file)
*/
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { chat, MODEL, stats } from "./llm.ts";
import { score } from "./score.ts";

const HERE = import.meta.dirname;
const SET = process.env.TB_SET ? `-${process.env.TB_SET}` : "";
const RES = join(HERE, `results${SET}`);
const CONTEXT_CHARS = Number(process.env.TB_CONTEXT_CHARS ?? 10_000);
type Q = { id: string; phase: string; category: string; q: string; gold: string[]; anyOf?: string[][]; forbid?: string[] };
// TB_DATA: the data directory when it is not data<-set> (results-blind-kimi answers data-blind, see analyze.ts)
const DATA = process.env.TB_DATA ?? `data${SET}`;
const { questions, today, company } = JSON.parse(readFileSync(join(HERE, DATA, "questions.json"), "utf8")) as { questions: Q[]; today: string; company?: string };
const byId = new Map(questions.map((q) => [`${q.phase}:${q.id}`, q]));

const SYSTEM = (t: string) =>
  `You answer questions about ${company ?? "Lumora, a cloud file storage company"}, using only the context below. Today is ${t}.\n` +
  "Give the specific answer (numbers, names) in one to three sentences. " +
  "If the context does not contain the answer, say you don't know. " +
  "If sources in the context disagree and nothing says which one is current, say that the sources disagree and give both values. " +
  "When the context dates its facts, use the one that applies at the time asked about.";

const systems = process.argv.slice(2).length
  ? process.argv.slice(2)
  : readdirSync(join(RES, "contexts"))
      .filter((f) => f.endsWith(".jsonl"))
      .map((f) => f.replace(/\.jsonl$/, ""));

type Row = { id: string; phase: string; context: string; ms?: number };
// --rescore: score the answers already in results/answers with the current gold (no model calls)
const RESCORE = process.env.TB_RESCORE === "1";
const previous = new Map<string, string>();
if (RESCORE)
  for (const sys of systems)
    for (const l of (existsSync(join(RES, "answers", `${sys}.jsonl`)) ? readFileSync(join(RES, "answers", `${sys}.jsonl`), "utf8") : "").split("\n").filter(Boolean)) {
      const a = JSON.parse(l) as { id: string; phase: string; answer: string };
      if (!a.answer.startsWith("ERROR")) previous.set(`${sys}:${a.phase}:${a.id}`, a.answer); // errored calls are asked again
    }
mkdirSync(join(RES, "answers"), { recursive: true });
const summary: Record<string, { byCat: Record<string, [number, number]>; total: [number, number]; ctxChars: number; ms: number[] }> = {};

for (const sys of systems) {
  if (!existsSync(join(RES, "contexts", `${sys}.jsonl`))) {
    console.log(`${sys}: no contexts yet, skipped`);
    continue;
  }
  const rows = readFileSync(join(RES, "contexts", `${sys}.jsonl`), "utf8")
    .split("\n")
    .filter(Boolean)
    .map((l) => JSON.parse(l) as Row);
  const t0 = Date.now();
  const out = await Promise.all(
    rows.map(async (r) => {
      const q = byId.get(`${r.phase}:${r.id}`);
      if (!q) return null;
      const ctx = r.context.slice(0, CONTEXT_CHARS);
      let answer = "";
      const prev = RESCORE ? previous.get(`${sys}:${r.phase}:${r.id}`) : undefined;
      if (prev !== undefined) answer = prev;
      else try {
        answer = await chat([
          { role: "system", content: SYSTEM(today) },
          { role: "user", content: `Context:\n${ctx || "(nothing found)"}\n\nQuestion: ${q.q}` },
        ]);
      } catch (e) {
        answer = `ERROR ${e instanceof Error ? e.message : e}`;
      }
      const s = score(answer, q);
      return { id: q.id, phase: q.phase, category: q.category, q: q.q, answer, ...s, ctxChars: ctx.length, ms: r.ms ?? null };
    }),
  );
  const done = out.filter((x): x is NonNullable<typeof x> => !!x);
  writeFileSync(join(RES, "answers", `${sys}.jsonl`), done.map((x) => JSON.stringify(x)).join("\n") + "\n");
  const byCat: Record<string, [number, number]> = {};
  for (const d of done) {
    const c = (byCat[d.category] ??= [0, 0]);
    c[0] += d.correct ? 1 : 0;
    c[1]++;
  }
  summary[sys] = { byCat, total: [done.filter((d) => d.correct).length, done.length], ctxChars: Math.round(done.reduce((a, d) => a + d.ctxChars, 0) / Math.max(1, done.length)), ms: done.map((d) => d.ms ?? 0) };
  console.log(`${sys}: ${summary[sys].total[0]}/${summary[sys].total[1]} correct (${((Date.now() - t0) / 1000).toFixed(0)}s)`);
}

/* ------------------------------------------------------------------ report (merged with earlier runs) */

const prevPath = join(RES, "summary.json");
const all = { ...(existsSync(prevPath) ? JSON.parse(readFileSync(prevPath, "utf8")) : {}), ...summary } as typeof summary;
writeFileSync(prevPath, JSON.stringify(all, null, 2));
const names = Object.keys(all).sort();
const cats = [...new Set(questions.map((q) => q.category))];
const pct = (c?: [number, number]) => (c ? `${Math.round((100 * c[0]) / c[1])}% (${c[0]}/${c[1]})` : "—");
const p = (xs: number[], q: number) => (xs.length ? [...xs].sort((a, b) => a - b)[Math.min(xs.length - 1, Math.floor(q * xs.length))] : 0);
const ingest = (s: string) => {
  const f = join(RES, "ingest", `${s}.json`);
  return existsSync(f) ? (JSON.parse(readFileSync(f, "utf8")) as Record<string, { ms: number; llmCalls?: number }>) : null;
};
let md = `# TruthBench results\n\nAnswer model for every system: \`${MODEL}\` (${process.env.TB_MODEL_NOTE ?? "thinking off, temperature 0"}), same prompt, context capped at ${CONTEXT_CHARS} characters. Scoring is deterministic against gold values (results/answers/*.jsonl has every answer).\n\n`;
md += `| Category | ${names.join(" | ")} |\n| --- | ${names.map(() => "---").join(" | ")} |\n`;
for (const c of cats) md += `| ${c} | ${names.map((n) => pct(all[n].byCat[c])).join(" | ")} |\n`;
md += `| **all** | ${names.map((n) => `**${pct(all[n].total)}**`).join(" | ")} |\n`;
md += `| avg context chars | ${names.map((n) => all[n].ctxChars).join(" | ")} |\n`;
md += `| retrieval p50 / p95 ms | ${names.map((n) => `${p(all[n].ms, 0.5)} / ${p(all[n].ms, 0.95)}`).join(" | ")} |\n`;
md += `| ingest v1 (s, LLM calls) | ${names.map((n) => (ingest(n)?.v1 ? `${(ingest(n)!.v1.ms / 1000).toFixed(0)} s, ${ingest(n)!.v1.llmCalls ?? 0}` : "—")).join(" | ")} |\n`;
md += `| update v2 (s, LLM calls) | ${names.map((n) => (ingest(n)?.v2 ? `${(ingest(n)!.v2.ms / 1000).toFixed(0)} s, ${ingest(n)!.v2.llmCalls ?? 0}` : "—")).join(" | ")} |\n`;
writeFileSync(join(RES, "report.md"), md);
console.log(md);
console.log("answer calls", stats);
